import { readFileSync, existsSync } from "fs";
import path from "path";
import { pool } from "../lib/db";
import { hashPassword } from "../lib/password";

// Test accounts per DESIGN §9.2 (mock mode only).
const TEST_PASSWORD = "Hw-test-pass";
export const SEED_USERS = [
  { username: "staff1", role: "staff", unit: "U1" },
  { username: "staff2", role: "staff", unit: "U2" },
  { username: "reviewer1", role: "reviewer", unit: null },
  { username: "admin1", role: "admin", unit: null },
] as const;

function loadSchema(): string {
  const candidates = [
    path.join(process.cwd(), "db", "schema.sql"),
    path.join(process.cwd(), "web", "db", "schema.sql"),
    path.join(__dirname, "schema.sql"),
  ];
  for (const p of candidates) if (existsSync(p)) return readFileSync(p, "utf8");
  throw new Error("schema.sql not found");
}

let ready: Promise<void> | null = null;

/** Create schema + seed users. Idempotent and safe under concurrent starts. */
export function initDb(): Promise<void> {
  return (ready ??= run().catch((e) => { ready = null; throw e; }));
}

async function run() {
  const c = await pool.connect();
  try {
    await c.query("SELECT pg_advisory_lock(431001)");
    try {
      await c.query(loadSchema());
      await seedUsers(c);
    } finally {
      await c.query("SELECT pg_advisory_unlock(431001)");
    }
  } finally {
    c.release();
  }
}

async function seedUsers(c: { query: (t: string, p?: any[]) => Promise<any> }) {
  for (const u of SEED_USERS) {
    const ex = await c.query("SELECT 1 FROM users WHERE username=$1", [u.username]);
    if (ex.rowCount) {
      // keep role/unit aligned, never overwrite an existing hash
      await c.query("UPDATE users SET role=$2, unit=$3 WHERE username=$1", [u.username, u.role, u.unit]);
    } else {
      await c.query(
        "INSERT INTO users (username, password_hash, role, unit) VALUES ($1,$2,$3,$4)",
        [u.username, await hashPassword(TEST_PASSWORD), u.role, u.unit],
      );
    }
  }
}
