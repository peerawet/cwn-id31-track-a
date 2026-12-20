// หน้า /results — ทุกรายการที่มีสิทธิ์เห็น ในหน้าเดียว (ไม่แบ่งหน้า) รายการใหม่อยู่บน
// G12: staff เห็นเฉพาะหน่วยตัวเอง · reviewer เห็นทุกหน่วย · admin ถูกพากลับ /login
// อัปเดตเองทุก 2 วินาทีด้วยสคริปต์ฝั่งเบราว์เซอร์ (ดึงหน้าเดิมมาแทนที่ #live) · build-stamp อยู่ใน layout
// API: POST /api/items/{id}/override {to_status, reason} · POST /api/items/{id}/resubmit · GET /api/items/{id}/image
import { guardPage } from "../../lib/auth";
import { query } from "../../lib/db";
import { Nav } from "../ui";

export const dynamic = "force-dynamic";

interface Row {
  id: number; filename: string; unit: string; urgent: boolean; state: string;
  original_status: string | null; final_status: string | null; seq: number | null;
  attempts: number; upstream: string | null; request_id: string | null; created_at: Date;
  answer: { rbc: number; wbc: number; plt: number } | null; resubmitted: boolean;
}

const LABEL: Record<string, string> = {
  OK: "ปกติ", WARN: "เฝ้าระวัง", ALERT: "เตือน", INVALID: "ภาพใช้ไม่ได้",
  ERROR: "ผิดพลาด", QUEUED: "รอคิว", PROCESSING: "กำลังประมวลผล",
};
const COLOR: Record<string, string> = {
  OK: "#1b7f3b", WARN: "#a66a00", ALERT: "#b3261e", INVALID: "#555", ERROR: "#b3261e",
  QUEUED: "#245fb0", PROCESSING: "#245fb0",
};

const CSS = `
main.rs{font-family:system-ui,sans-serif;max-width:1200px;margin:0 auto;padding:12px}
.rs h1{font-size:1.4rem;margin:.2em 0}
.rs .bar{display:flex;gap:12px;flex-wrap:wrap;align-items:center;margin:8px 0}
.rs .wrap{overflow-x:auto;-webkit-overflow-scrolling:touch}
.rs table{border-collapse:collapse;width:100%;font-size:.9rem}
.rs th,.rs td{border-bottom:1px solid #ddd;padding:6px 8px;text-align:left;white-space:nowrap}
.rs th{background:#f4f4f4;position:sticky;top:0}
.rs .st{font-weight:700}
.rs button{min-height:36px;padding:4px 12px;font-size:1rem}
.rs dialog{width:min(92vw,420px);border:1px solid #888;border-radius:8px}
.rs dialog label{display:block;margin:10px 0 4px}
.rs dialog select,.rs dialog textarea{width:100%;font-size:1rem;box-sizing:border-box}
.rs .err{color:#b3261e}
@media(max-width:640px){
 .rs table,.rs tbody,.rs tr,.rs td{display:block}
 .rs thead{display:none}
 .rs tr{border:1px solid #ccc;border-radius:6px;margin:8px 0;padding:6px}
 .rs td{border:0;padding:2px 4px;white-space:normal}
 .rs td::before{content:attr(data-l) ": ";color:#666}
}`;

const SCRIPT = `
(function(){
  var dlg=document.getElementById('ov-dialog');
  var cur=null;
  function $(s){return dlg.querySelector(s)}
  function isOpen(){return !!dlg&&dlg.open}
  document.addEventListener('click',function(e){
    var t=e.target.closest&&e.target.closest('[data-act]');
    if(!t)return;
    var act=t.getAttribute('data-act'),id=t.getAttribute('data-id');
    if(act==='open'&&dlg){
      cur=id;$('[data-testid=override-error]').textContent='';
      $('[data-testid=override-reason]').value='';
      $('[data-testid=override-status]').value=t.getAttribute('data-status')||'OK';
      document.getElementById('ov-title').textContent='แก้ผลรายการ '+t.getAttribute('data-name');
      dlg.showModal();
    } else if(act==='close'&&dlg){dlg.close();cur=null;}
    else if(act==='resubmit'){
      t.disabled=true;
      fetch('/api/items/'+id+'/resubmit',{method:'POST'}).then(function(r){
        return r.json().catch(function(){return{}}).then(function(j){
          if(!r.ok){alert(j.error||('ส่งใหม่ไม่สำเร็จ ('+r.status+')'));t.disabled=false;}
          else refresh();});
      }).catch(function(){t.disabled=false;alert('เชื่อมต่อไม่ได้')});
    }
  });
  if(dlg){dlg.addEventListener('close',function(){cur=null});
  document.getElementById('ov-form').addEventListener('submit',function(e){
    e.preventDefault();
    var err=$('[data-testid=override-error]'),btn=$('[data-testid=override-submit]');
    err.textContent='';btn.disabled=true;
    fetch('/api/items/'+cur+'/override',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({to_status:$('[data-testid=override-status]').value,reason:$('[data-testid=override-reason]').value})})
    .then(function(r){return r.json().catch(function(){return{}}).then(function(j){
      btn.disabled=false;
      if(!r.ok){err.textContent=j.error||('แก้ผลไม่สำเร็จ ('+r.status+')');return;}
      dlg.close();cur=null;refresh();});})
    .catch(function(){btn.disabled=false;err.textContent='เชื่อมต่อไม่ได้'});
  });}
  var busy=false;
  function refresh(){
    if(busy||isOpen())return;busy=true;
    fetch(location.pathname,{cache:'no-store',credentials:'same-origin'}).then(function(r){
      if(r.redirected&&r.url.indexOf('/login')>=0){location.href='/login';return null;}
      return r.text();
    }).then(function(h){
      if(!h||isOpen())return;
      var d=new DOMParser().parseFromString(h,'text/html').getElementById('live');
      var l=document.getElementById('live');
      if(d&&l)l.innerHTML=d.innerHTML;
    }).catch(function(){}).then(function(){busy=false});
  }
  setInterval(refresh,2000);
})();`;

function fmt(d: Date) {
  return new Intl.DateTimeFormat("th-TH", {
    timeZone: "Asia/Bangkok", day: "2-digit", month: "2-digit", hour: "2-digit",
    minute: "2-digit", second: "2-digit", hour12: false,
  }).format(d);
}

export default async function ResultsPage() {
  const user = await guardPage("staff", "reviewer");
  const isReviewer = user.role === "reviewer";
  const r = await query<Row>(
    `SELECT i.id, i.filename, b.unit, b.urgent, i.state, i.original_status, i.final_status,
            i.seq, i.attempts, i.upstream, i.request_id, b.created_at, i.answer,
            EXISTS (SELECT 1 FROM items c WHERE c.resubmit_of = i.id) AS resubmitted
       FROM items i JOIN batches b ON b.id = i.batch_id
      WHERE ($1::text IS NULL OR b.unit = $1)
      ORDER BY b.created_at DESC, i.id DESC`,
    [isReviewer ? null : user.unit],
  );
  const rows = r.rows;
  const shown = (x: Row) => (x.state === "DONE" ? x.final_status ?? "" : x.state);
  const count = (s: string) => rows.filter((x) => shown(x) === s).length;
  const pending = rows.filter((x) => x.state === "QUEUED" || x.state === "PROCESSING").length;

  return (
    <>
    <Nav user={user} />
    <main className="rs" data-testid="results-page">
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <h1>ผลการตรวจ</h1>
      <div id="live">
        <div className="bar" data-testid="results-summary">
          <span>ทั้งหมด {rows.length} รายการ</span>
          <span>รอ/กำลังทำ {pending}</span>
          {["OK", "WARN", "ALERT", "INVALID", "ERROR"].map((s) => (
            <span key={s} style={{ color: COLOR[s] }}>{LABEL[s]} {count(s)}</span>
          ))}
          <small>อัปเดตอัตโนมัติทุก 2 วินาที</small>
        </div>
        <div className="wrap">
          <table>
            <thead>
              <tr>
                <th>ไฟล์</th><th>หน่วย</th><th>ด่วน</th><th>สถานะ</th><th>สถานะเดิม</th><th>RBC</th><th>WBC</th><th>PLT</th>
                <th>ลำดับ</th><th>ครั้งที่ส่ง</th><th>upstream</th><th>เวลา</th><th>ดำเนินการ</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((x) => {
                const s = shown(x);
                return (
                  <tr key={x.id} data-testid="result-row"
                    data-item={x.filename} data-unit={x.unit} data-urgent={x.urgent ? "true" : "false"}
                    data-status={s} data-original-status={x.original_status ?? ""}
                    data-seq={x.seq ?? ""} data-attempts={x.attempts}
                    data-upstream={x.upstream ?? ""} data-request-id={x.request_id ?? ""}>
                    <td data-l="ไฟล์">{x.filename}</td>
                    <td data-l="หน่วย">{x.unit}</td>
                    <td data-l="ด่วน">{x.urgent ? "ด่วน" : "-"}</td>
                    <td data-l="สถานะ"><span className="st" style={{ color: COLOR[s] }}>{s} · {LABEL[s] ?? s}</span></td>
                    <td data-l="สถานะเดิม">{x.original_status ?? "-"}</td>
                    <td data-l="RBC">{x.answer?.rbc ?? "-"}</td>
                    <td data-l="WBC">{x.answer?.wbc ?? "-"}</td>
                    <td data-l="PLT">{x.answer?.plt ?? "-"}</td>
                    <td data-l="ลำดับ">{x.seq ?? "-"}</td>
                    <td data-l="ครั้งที่ส่ง">{x.attempts}</td>
                    <td data-l="upstream">{x.upstream ?? "-"}</td>
                    <td data-l="เวลา">{fmt(new Date(x.created_at))}</td>
                    <td data-l="ดำเนินการ">
                      <a href={`/results/${x.id}`}>ดูภาพ</a>{" "}
                      {isReviewer && x.state === "DONE" && (
                        <button type="button" data-testid="override-open" data-act="open"
                          data-id={x.id} data-name={x.filename} data-status={x.final_status ?? "OK"}>แก้ผล</button>
                      )}
                      {!isReviewer && x.state === "ERROR" && !x.resubmitted && (
                        <button type="button" data-testid="resubmit" data-act="resubmit" data-id={x.id}>ส่งใหม่</button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {rows.length === 0 && <p>ยังไม่มีรายการ</p>}
        </div>
      </div>

      {isReviewer && (
        <dialog id="ov-dialog" data-testid="override-dialog" aria-labelledby="ov-title">
          <form id="ov-form" method="dialog">
            <h2 id="ov-title" style={{ fontSize: "1.1rem" }}>แก้ผล</h2>
            <label htmlFor="ov-status">สถานะใหม่</label>
            <select id="ov-status" data-testid="override-status" defaultValue="OK">
              {["OK", "WARN", "ALERT", "INVALID"].map((s) => (
                <option key={s} value={s}>{s} · {LABEL[s]}</option>
              ))}
            </select>
            <label htmlFor="ov-reason">เหตุผล (อย่างน้อย 10 ตัวอักษร)</label>
            <textarea id="ov-reason" data-testid="override-reason" rows={3} />
            <div className="err" role="alert" data-testid="override-error" />
            <div className="bar">
              <button type="submit" data-testid="override-submit">บันทึก</button>
              <button type="button" data-act="close">ยกเลิก</button>
            </div>
          </form>
        </dialog>
      )}
      <script dangerouslySetInnerHTML={{ __html: SCRIPT }} />
    </main>
    </>
  );
}
