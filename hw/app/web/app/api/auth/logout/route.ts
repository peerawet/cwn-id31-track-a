import { NextResponse } from "next/server";
import { COOKIE } from "../../../../lib/auth";

export const dynamic = "force-dynamic";

export async function POST() {
  const out = NextResponse.json({ ok: true });
  out.cookies.set(COOKIE, "", { httpOnly: true, path: "/", maxAge: 0 });
  return out;
}
