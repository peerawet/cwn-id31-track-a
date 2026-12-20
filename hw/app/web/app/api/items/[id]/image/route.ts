// GET /api/items/{id}/image — ภาพต้นฉบับ ตรวจหน่วยงานที่เซิร์ฟเวอร์ (DESIGN §8)
import { readFile } from "fs/promises";
import { errorResponse } from "../../../../../lib/auth";
import { getItem, requireViewer } from "../../../../../lib/items";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const it = await getItem((await params).id, await requireViewer());
    if (!it?.file_path) return Response.json({ error: "ไม่พบภาพ" }, { status: 404 });
    let buf: Buffer;
    try { buf = await readFile(it.file_path); } catch { return Response.json({ error: "ไม่พบภาพ" }, { status: 404 }); }
    return new Response(new Uint8Array(buf), {
      headers: {
        "Content-Type": /\.png$/i.test(it.file_path) ? "image/png" : "image/jpeg",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) {
    return errorResponse(e);
  }
}
