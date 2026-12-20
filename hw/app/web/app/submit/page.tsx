// /submit — ผู้ส่งงานเท่านั้น · กติกาทั้งหมดตรวจที่ /api/submit หน้านี้แสดงข้อความที่เซิร์ฟเวอร์ตอบ
import { guardPage } from "../../lib/auth";
import { Nav } from "../ui";

export const dynamic = "force-dynamic";

const SCRIPT = `
document.getElementById('submit-form').addEventListener('submit',function(e){
  e.preventDefault();
  var f=e.target,err=document.getElementById('submit-error'),ok=document.getElementById('submit-ok');
  var btn=f.querySelector('button'),fd=new FormData(),files=f.files.files;
  for(var i=0;i<files.length;i++)fd.append('files',files[i],files[i].name);
  if(f.urgent.checked)fd.append('urgent','1');
  err.textContent='';ok.textContent='';btn.disabled=true;
  fetch('/api/submit',{method:'POST',body:fd}).then(function(r){
    if(r.status===401){location.href='/login';return;}
    return r.json().catch(function(){return{}}).then(function(j){
      btn.disabled=false;
      if(r.status===201){ok.textContent='รับแล้ว '+j.count+' รายการ'+(j.urgent?' (ด่วน)':'')+' · ชุดที่ '+j.batch_id;f.reset();return;}
      err.textContent=j.error||('ส่งไม่สำเร็จ ('+r.status+')');
    });
  }).catch(function(){btn.disabled=false;err.textContent='เชื่อมต่อไม่ได้ ยังไม่ได้รับงาน'});
});`;

export default async function SubmitPage() {
  const user = await guardPage("staff");
  return (
    <>
      <Nav user={user} />
      <main className="page">
        <h1>ส่งภาพสเมียร์เลือด</h1>
        <p>ชุดละ 1–30 ไฟล์ · JPG หรือ PNG ไฟล์ละไม่เกิน 5 MB · ชุดด่วนไม่เกิน 5 ไฟล์</p>
        <form id="submit-form" className="form">
          <label>ไฟล์ภาพ
            <input type="file" name="files" multiple accept=".jpg,.jpeg,.png,image/jpeg,image/png" data-testid="submit-files" />
          </label>
          <label className="row">
            <input type="checkbox" name="urgent" data-testid="submit-urgent" /> งานด่วนทั้งชุด
          </label>
          <div id="submit-error" className="error" role="alert" data-testid="submit-error" />
          <div id="submit-ok" className="ok" role="status" data-testid="submit-ok" />
          <button type="submit" data-testid="submit-send">ส่งชุด</button>
        </form>
        <p><a href="/results">ดูผล</a></p>
        <script dangerouslySetInnerHTML={{ __html: SCRIPT }} />
      </main>
    </>
  );
}
