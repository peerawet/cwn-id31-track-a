// /telemetry — ผู้ดูแลระบบเท่านั้น
import { guardPage } from "../../lib/auth";
import { telemetry } from "../../lib/telemetry";
import { LiveRefresh, Nav } from "../ui";

export const dynamic = "force-dynamic";

export default async function TelemetryPage() {
  const user = await guardPage("admin");
  const t = await telemetry();
  return (
    <>
      <Nav user={user} />
      <main className="page">
        <h1>สถานะระบบ</h1>
        <div id="live">
          <p>งานปกติที่ค้าง: <strong data-testid="telemetry-pending">{t.pending}</strong> จากเพดาน 200
            {t.paused && <span className="red"> · Dispatcher หยุดอยู่</span>}</p>
          <div className="scroll">
            <table>
              <thead><tr><th>upstream</th><th>สถานะ</th><th>คำตอบตั้งแต่ reset</th><th>คำตอบล่าสุด (UTC)</th></tr></thead>
              <tbody>
                {t.upstreams.map((u) => (
                  <tr key={u.upstream} data-testid="upstream-row" data-upstream={u.upstream} data-state={u.state} data-count={u.count}>
                    <td>{u.upstream}</td>
                    <td className={u.state === "down" ? "red" : "ok"}>{u.state}</td>
                    <td>{u.count}</td>
                    <td>{u.lastAnswer ? u.lastAnswer.toISOString() : "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {t.upstreams.length === 0 && <p>ยังไม่มีคำขอไปยัง upstream ตั้งแต่ reset</p>}
        </div>
        <LiveRefresh ms={2000} />
      </main>
    </>
  );
}
