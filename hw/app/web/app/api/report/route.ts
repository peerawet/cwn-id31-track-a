// GET /api/report?date=YYYY-MM-DD[&format=csv]  (reviewer only · G9 G10 G11)
// CSV columns: date,unit,total,ok,warn,alert,invalid,error,ok_rate
import { errorResponse, requireRole } from "../../../lib/auth";
import { bangkokDay } from "../../../lib/report";
import { dailyReport, validDay } from "../../../lib/report-data";

export const dynamic = "force-dynamic";

const CSV_COLUMNS = ["date", "unit", "total", "ok", "warn", "alert", "invalid", "error", "ok_rate"] as const;

export async function GET(req: Request) {
  try {
    await requireRole("reviewer");
  } catch (e) {
    return errorResponse(e);
  }
  const url = new URL(req.url);
  const date = url.searchParams.get("date") || bangkokDay(new Date());
  if (!validDay(date)) return Response.json({ error: "bad date" }, { status: 400 });
  const rows = await dailyReport(date);

  if (url.searchParams.get("format") === "csv") {
    const lines = [CSV_COLUMNS.join(","), ...rows.map((r) => CSV_COLUMNS.map((k) => r[k]).join(","))];
    return new Response(lines.join("\n") + "\n", {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="report-${date}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  }
  return Response.json({ date, rows }, { headers: { "Cache-Control": "no-store" } });
}
