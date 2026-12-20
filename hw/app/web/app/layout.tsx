import type { ReactNode } from "react";

export const dynamic = "force-dynamic";
export const metadata = { title: "BloodCount" };

const CSS = `
body{font-family:system-ui,sans-serif;margin:0;color:#1c1c1c;background:#fff}
.nav{display:flex;flex-wrap:wrap;gap:8px 16px;align-items:center;padding:10px 16px;border-bottom:1px solid #ddd;background:#f7f8fa}
.nav nav{display:flex;gap:14px}.nav .who{margin-left:auto;color:#555}
.page{max-width:1000px;margin:0 auto;padding:16px}
.page h1{font-size:1.4rem}
.page table{border-collapse:collapse;width:100%}
.page th,.page td{border-bottom:1px solid #ddd;padding:8px;text-align:left}
.page th{background:#f4f4f4}
.scroll{overflow-x:auto}
.form{display:grid;gap:12px;max-width:420px}
.form label{display:grid;gap:4px}.form label.row{display:flex;align-items:center;gap:8px}
.form input:not([type=checkbox]){font-size:1rem;padding:8px;box-sizing:border-box;width:100%}
button,.btn{min-height:36px;padding:6px 14px;font-size:1rem;cursor:pointer}
.error{color:#b3261e}.ok{color:#1b7f3b}.error:empty,.ok:empty,.err:empty{display:none}
.red{color:#b3261e;font-weight:700}
footer{padding:12px 16px;color:#666;font-size:.8rem;border-top:1px solid #eee;margin-top:24px;word-break:break-word}`;

export default function RootLayout({ children }: { children: ReactNode }) {
  const mode = process.env.AI_MODE || "mock";
  const stamp = [process.env.STUDENT_TAG, mode, process.env.GIT_COMMIT || "dev"];
  if (mode !== "mock" && process.env.VAST_INSTANCE_ID) stamp.push(`vast ${process.env.VAST_INSTANCE_ID}`);
  stamp.push(new Date().toISOString());
  return (
    <html lang="th">
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <style dangerouslySetInnerHTML={{ __html: CSS }} />
      </head>
      <body>
        {children}
        <footer data-testid="build-stamp">{stamp.join(" · ")}</footer>
      </body>
    </html>
  );
}
