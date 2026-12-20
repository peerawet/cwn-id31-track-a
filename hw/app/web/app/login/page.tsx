// /login — ส่งผ่าน /api/auth/login แล้วพาไปหน้าแรกของบทบาท
export const dynamic = "force-dynamic";

const SCRIPT = `
document.getElementById('login-form').addEventListener('submit',function(e){
  e.preventDefault();
  var f=e.target,err=document.getElementById('login-error'),btn=f.querySelector('button');
  err.textContent='';btn.disabled=true;
  fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({username:f.username.value.trim(),password:f.password.value})})
  .then(function(r){return r.json().catch(function(){return{}}).then(function(j){
    if(r.ok){location.href={staff:'/submit',reviewer:'/results',admin:'/telemetry'}[j.user.role]||'/';return;}
    btn.disabled=false;
    err.textContent=r.status===401?'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง':'เข้าสู่ระบบไม่สำเร็จ ('+r.status+')';
  });}).catch(function(){btn.disabled=false;err.textContent='เชื่อมต่อไม่ได้'});
});`;

export default function LoginPage() {
  return (
    <main className="page">
      <h1>BloodCount · เข้าสู่ระบบ</h1>
      <form id="login-form" className="form" method="post" action="/login">
        <label>ชื่อผู้ใช้
          <input name="username" data-testid="login-username" autoComplete="username" autoCapitalize="none" />
        </label>
        <label>รหัสผ่าน
          <input name="password" type="password" data-testid="login-password" autoComplete="current-password" />
        </label>
        <div id="login-error" className="error" role="alert" data-testid="login-error" />
        <button type="submit" data-testid="login-submit">เข้าสู่ระบบ</button>
      </form>
      <script dangerouslySetInnerHTML={{ __html: SCRIPT }} />
    </main>
  );
}
