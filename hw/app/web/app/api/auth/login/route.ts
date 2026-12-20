import { NextRequest, NextResponse } from "next/server";
import { login, COOKIE, cookieOpts } from "../../../../lib/auth";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  let body: any = null;
  try {
    const ct = req.headers.get("content-type") || "";
    body = ct.includes("json") ? await req.json() : Object.fromEntries(await req.formData());
  } catch {}
  const username = typeof body?.username === "string" ? body.username : "";
  const password = typeof body?.password === "string" ? body.password : "";
  const r = username && password ? await login(username, password) : null;
  if (!r) return NextResponse.json({ error: "invalid credentials" }, { status: 401 });
  const out = NextResponse.json({ ok: true, user: r.user });
  out.cookies.set(COOKIE, r.token, cookieOpts);
  return out;
}
