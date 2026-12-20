// /report — ผู้ตรวจทานเท่านั้น · เปิดมาเป็นวันนี้ตามเวลา Asia/Bangkok
import { guardPage } from "../../lib/auth";
import { bangkokDay } from "../../lib/report";
import { dailyReport, validDay } from "../../lib/report-data";
import { LiveRefresh, Nav } from "../ui";

export const dynamic = "force-dynamic";

const SCRIPT = `
document.getElementById('report-date').addEventListener('change',function(e){
  if(!e.target.value)return;
  var u='/report?date='+encodeURIComponent(e.target.value);
  history.replaceState(null,'',u);window.__refresh(u);
});`;

export default async function ReportPage({ searchParams }: { searchParams: Promise<{ date?: string | string[] }> }) {
  const user = await guardPage("reviewer");
  const q = (await searchParams).date;
  const date = typeof q === "string" && validDay(q) ? q : bangkokDay(new Date());
  const rows = await dailyReport(date);
  return (
    <>
      <Nav user={user} />
      <main className="page">
        <h1>รายงานรายวัน</h1>
        <label>วันที่ส่ง (เวลาไทย){" "}
          <input type="date" id="report-date" data-testid="report-date" defaultValue={date} />
        </label>
        <div id="live">
          <p>รายงานของวันที่ <span data-testid="report-day">{date}</span></p>
          <div className="scroll">
            <table>
              <thead>
                <tr><th>หน่วย</th><th>ทั้งหมด</th><th>OK</th><th>WARN</th><th>ALERT</th><th>INVALID</th><th>ERROR</th><th>อัตราปกติ (%)</th></tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.unit} data-testid="report-row" data-unit={r.unit} data-ok-rate={r.ok_rate} data-alert={r.alert_attr}
                    data-total={r.total} data-n-ok={r.ok} data-n-warn={r.warn} data-n-alert={r.alert}
                    data-n-invalid={r.invalid} data-n-error={r.error}>
                    <td>{r.unit}</td><td>{r.total}</td><td>{r.ok}</td><td>{r.warn}</td><td>{r.alert}</td>
                    <td>{r.invalid}</td><td>{r.error}</td>
                    <td className={r.alert_attr === "red" ? "red" : undefined}>
                      {r.ok_rate}{r.alert_attr === "red" ? " · ต่ำกว่า 70.0" : ""}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p><a href={`/api/report?date=${date}&format=csv`} download={`report-${date}.csv`} data-testid="report-export-csv">ดาวน์โหลด CSV</a></p>
        </div>
        <LiveRefresh ms={5000} />
        <script dangerouslySetInnerHTML={{ __html: SCRIPT }} />
      </main>
    </>
  );
}
