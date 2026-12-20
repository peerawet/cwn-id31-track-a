import { rm } from "fs/promises";
import path from "path";
import { query } from "../../../../lib/db";
import { initDb } from "../../../../db/init";
import { resetAll } from "../../../../lib/dispatcher";
import { denyTestApi } from "../../../../lib/test-api";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const denied = denyTestApi(req);
  if (denied) return denied;
  await initDb();
  const ids = (await query<{ id: number }>("SELECT id FROM batches")).rows.map((r) => r.id);
  await resetAll();
  const dir = process.env.UPLOAD_DIR || "/data/uploads";
  await Promise.all(ids.map((id) => rm(path.join(dir, String(id)), { recursive: true, force: true }).catch(() => {})));
  return Response.json({ ok: true });
}
