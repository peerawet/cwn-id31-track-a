import { createHmac, randomBytes, timingSafeEqual } from "crypto";
import { readFileSync, writeFileSync } from "fs";
import path from "path";
import { cookies } from "next/headers";
import { query } from "./db";
import { initDb } from "../db/init";
import { verifyPassword } from "./password";

export type Role = "staff" | "reviewer" | "admin";
export interface SessionUser { id: number; username: string; role: Role; unit: string | null }

export const COOKIE = "bc_session";
const MAX_AGE = 8 * 3600;

// Next.js โหลดโมดูลนี้แยกสำเนาสำหรับหน้าและ route จึงเก็บ secret ที่ globalThis
// ลำดับ: env SESSION_SECRET → ไฟล์ใน volume ของเว็บ (สุ่มครั้งแรก, mode 600) → สุ่มในหน่วยความจำ
const g = globalThis as unknown as { __bcSecret?: string };
function secret(): string {
  if (g.__bcSecret) return g.__bcSecret;
  if (process.env.SESSION_SECRET) return (g.__bcSecret = process.env.SESSION_SECRET);
  const file = path.join(process.env.UPLOAD_DIR || "/data/uploads", ".session_secret");
  const fresh = randomBytes(32).toString("hex");
  try {
    writeFileSync(file, fresh, { flag: "wx", mode: 0o600 });
    return (g.__bcSecret = fresh);
  } catch {
    let saved = "";
    try { saved = readFileSync(file, "utf8").trim(); } catch { /* ไม่มี volume: ใช้ค่าในหน่วยความจำ */ }
    return (g.__bcSecret = saved.length >= 32 ? saved : fresh);
  }
}

function sign(payload: string) {
  return createHmac("sha256", secret()).update(payload).digest("base64url");
}

export function makeToken(userId: number): string {
  const p = `${userId}.${Math.floor(Date.now() / 1000) + MAX_AGE}`;
  return `${p}.${sign(p)}`;
}

function parseToken(t: string | undefined): number | null {
  if (!t) return null;
  const parts = t.split(".");
  if (parts.length !== 3) return null;
  const p = `${parts[0]}.${parts[1]}`;
  const a = Buffer.from(sign(p)), b = Buffer.from(parts[2]);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  if (Number(parts[1]) < Date.now() / 1000) return null;
  const id = Number(parts[0]);
  return Number.isInteger(id) ? id : null;
}

/** Current user from cookie, re-read from DB every call (role/unit never trusted from client). */
export async function getUser(): Promise<SessionUser | null> {
  const id = parseToken((await cookies()).get(COOKIE)?.value);
  if (id == null) return null;
  await initDb();
  const r = await query<SessionUser>("SELECT id, username, role, unit FROM users WHERE id=$1", [id]);
  return r.rows[0] ?? null;
}

export class HttpError extends Error {
  constructor(public status: 401 | 403, msg: string) { super(msg); }
}

/**
 * Server-side role check. Throws HttpError 401 (not logged in) / 403 (wrong role).
 * In API routes: catch and call errorResponse(e). In pages: use guardPage().
 */
export async function requireRole(...roles: Role[]): Promise<SessionUser> {
  const u = await getUser();
  if (!u) throw new HttpError(401, "unauthenticated");
  if (!roles.includes(u.role)) throw new HttpError(403, "forbidden");
  return u;
}

export function errorResponse(e: unknown): Response {
  if (e instanceof HttpError) return Response.json({ error: e.message }, { status: e.status });
  throw e;
}

/** For server components: redirect to /login on any failure. */
export async function guardPage(...roles: Role[]): Promise<SessionUser> {
  const { redirect } = await import("next/navigation");
  try {
    return await requireRole(...roles);
  } catch (e) {
    if (e instanceof HttpError) redirect("/login");
    throw e;
  }
}

export async function login(username: string, password: string): Promise<{ user: SessionUser; token: string } | null> {
  await initDb();
  const r = await query<SessionUser & { password_hash: string }>(
    "SELECT id, username, role, unit, password_hash FROM users WHERE username=$1", [username]);
  const row = r.rows[0];
  // verify against a dummy hash when unknown to keep timing similar
  const ok = await verifyPassword(password, row?.password_hash ?? "scrypt$16384$00$00");
  if (!row || !ok) return null;
  const { password_hash, ...user } = row;
  return { user, token: makeToken(user.id) };
}

export const cookieOpts = { httpOnly: true, sameSite: "lax" as const, path: "/", maxAge: MAX_AGE };
