import { initDb } from "../../../../db/init";
import { setPaused } from "../../../../lib/dispatcher";
import { denyTestApi } from "../../../../lib/test-api";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const denied = denyTestApi(req);
  if (denied) return denied;
  const body = await req.json().catch(() => null);
  if (typeof body?.paused !== "boolean") {
    return Response.json({ error: 'ต้องส่ง {"paused": true} หรือ {"paused": false}' }, { status: 400 });
  }
  await initDb();
  await setPaused(body.paused);
  return Response.json({ ok: true, paused: body.paused });
}
