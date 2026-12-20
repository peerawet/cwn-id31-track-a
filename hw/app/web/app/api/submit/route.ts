// POST /api/submit — ส่งชุดภาพ (multipart: files[] + urgent) · G1 G2 G3 G6 G12
import { NextRequest, NextResponse } from "next/server";
import { mkdir, writeFile, rm } from "fs/promises";
import path from "path";
import { requireRole, errorResponse } from "../../../lib/auth";
import { tx } from "../../../lib/db";
import { initDb } from "../../../db/init";
import { limits, urgentBatchAllowed } from "../../../lib/rules";
import { queueFull, reserveNormal } from "../../../lib/queue";
import { kick } from "../../../lib/dispatcher";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_FILES = 30;                 // G1
const MAX_BYTES = 5 * 1024 * 1024;    // G2
const OK_EXT: Record<string, string[]> = {
  ".jpg": ["image/jpeg"], ".jpeg": ["image/jpeg"], ".png": ["image/png"],
};

function reject(status: number, error: string, headers?: Record<string, string>) {
  return NextResponse.json({ error }, { status, headers });
}

export async function POST(req: NextRequest) {
  // G12: เฉพาะผู้ส่งงาน (staff) — ผู้ตรวจทาน/ผู้ดูแลได้ 403
  let user;
  try { user = await requireRole("staff"); } catch (e) { return errorResponse(e); }
  if (!user.unit) return reject(403, "forbidden");

  let form: FormData;
  try { form = await req.formData(); } catch { return reject(400, "ต้องส่งเป็น multipart/form-data"); }

  const files = [...form.getAll("files"), ...form.getAll("file")].filter(
    (f): f is File => typeof f !== "string");
  const u = String(form.get("urgent") ?? "").toLowerCase();
  const urgent = u === "1" || u === "true" || u === "on";
  const n = files.length;

  // G1: 1–30 รายการ
  if (n < 1) return reject(400, "ต้องเลือกอย่างน้อย 1 ไฟล์");
  if (n > MAX_FILES) return reject(400, `ชุดต้องไม่เกิน ${MAX_FILES} ไฟล์ (ส่งมา ${n})`);
  // G3: ชุดด่วนไม่เกินเพดาน (ตรวจก่อนเปิด transaction)
  if (urgent && !urgentBatchAllowed(n, limits()))
    return reject(400, "ชุดด่วนต้องไม่เกิน 5 ไฟล์");
  // G2: JPG/PNG ไม่เกิน 5 MiB
  for (const f of files) {
    const ext = path.extname(f.name || "").toLowerCase();
    const mimes = OK_EXT[ext];
    if (!mimes || (f.type && !mimes.includes(f.type)))
      return reject(400, `ไฟล์ ${f.name || "(ไม่มีชื่อ)"} ต้องเป็น JPG หรือ PNG`);
    if (f.size > MAX_BYTES)
      return reject(400, `ไฟล์ ${f.name} ใหญ่เกิน 5 MB`);
    if (f.size === 0) return reject(400, `ไฟล์ ${f.name} ว่างเปล่า`);
  }

  await initDb();
  const uploadDir = process.env.UPLOAD_DIR || "/data/uploads";
  const written: string[] = [];
  try {
    const out = await tx(async (c) => {
      if (!urgent) {
        // G6: ล็อกแล้วนับ P จึงบันทึก — สองหน่วยส่งพร้อมกันไม่เกิน 200
        const wait = await reserveNormal(c, n);
        if (wait !== null) return { retryAfter: wait };
      }
      const b = await c.query(
        "INSERT INTO batches (user_id, unit, urgent) VALUES ($1,$2,$3) RETURNING id",
        [user.id, user.unit, urgent]);
      const batchId: number = b.rows[0].id;
      const dir = path.join(uploadDir, String(batchId));
      await mkdir(dir, { recursive: true });
      const ids: number[] = [];
      for (const f of files) {
        const ins = await c.query(
          "INSERT INTO items (batch_id, filename) VALUES ($1,$2) RETURNING id",
          [batchId, f.name]);
        const id: number = ins.rows[0].id;
        const fp = path.join(dir, `${id}${path.extname(f.name).toLowerCase()}`);
        await writeFile(fp, Buffer.from(await f.arrayBuffer()));
        written.push(fp);
        await c.query("UPDATE items SET file_path=$1 WHERE id=$2", [fp, id]);
        ids.push(id);
      }
      return { batchId, ids, retryAfter: undefined };
    });
    if (out.retryAfter !== undefined) {
      return queueFull(out.retryAfter);
    }
    kick();
    return NextResponse.json(
      { batch_id: out.batchId, unit: user.unit, urgent, count: n, item_ids: out.ids },
      { status: 201 });
  } catch (e) {
    await cleanup(written);   // rollback แล้ว ลบไฟล์ที่เขียนไปแล้วด้วย
    throw e;
  }
}

async function cleanup(paths: string[]) {
  await Promise.all(paths.map((p) => rm(p, { force: true }).catch(() => {})));
}
