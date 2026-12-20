// ส่วนหัวร่วมของทุกหน้าหลังเข้าสู่ระบบ · เมนูแสดงตามบทบาท (สิทธิ์จริงตรวจที่เซิร์ฟเวอร์ในแต่ละหน้า)
import type { SessionUser } from "../lib/auth";

const ROLE: Record<SessionUser["role"], string> = { staff: "ผู้ส่งงาน", reviewer: "ผู้ตรวจทาน", admin: "ผู้ดูแลระบบ" };
const MENU: Record<SessionUser["role"], [string, string][]> = {
  staff: [["/submit", "ส่งงาน"], ["/results", "ผล"]],
  reviewer: [["/results", "ผล"], ["/report", "รายงานรายวัน"]],
  admin: [["/telemetry", "สถานะระบบ"]],
};

const LOGOUT = `document.getElementById('logout').addEventListener('click',function(){
  fetch('/api/auth/logout',{method:'POST'}).then(function(){location.href='/login'});
});`;

export function Nav({ user }: { user: SessionUser }) {
  return (
    <header className="nav">
      <strong>BloodCount</strong>
      <nav>{MENU[user.role].map(([href, label]) => <a key={href} href={href}>{label}</a>)}</nav>
      <span className="who">{user.username} · {ROLE[user.role]}{user.unit ? ` · ${user.unit}` : ""}</span>
      <button type="button" id="logout" data-testid="logout">ออกจากระบบ</button>
      <script dangerouslySetInnerHTML={{ __html: LOGOUT }} />
    </header>
  );
}

/** แทนที่ #live ด้วยเนื้อหาล่าสุดของหน้าเดิมทุก ms มิลลิวินาที · window.__refresh(url) เรียกเองได้ */
export function LiveRefresh({ ms }: { ms: number }) {
  const js = `(function(){
  var seq=0;
  window.__refresh=function(url){
    var my=++seq;
    return fetch(url||location.href,{cache:'no-store',credentials:'same-origin'}).then(function(r){
      if(r.redirected&&r.url.indexOf('/login')>=0){location.href='/login';return null;}
      return r.ok?r.text():null;
    }).then(function(h){
      if(!h||my!==seq)return;
      var d=new DOMParser().parseFromString(h,'text/html').getElementById('live'),l=document.getElementById('live');
      if(d&&l)l.innerHTML=d.innerHTML;
    }).catch(function(){});
  };
  setInterval(function(){window.__refresh()},${ms});
})();`;
  return <script dangerouslySetInnerHTML={{ __html: js }} />;
}
