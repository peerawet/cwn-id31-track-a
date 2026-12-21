#!/usr/bin/env bash
# D1 exploration with playwright-cli (session-based, headless chromium) · one log per charter in test/evidence/exploration/
#   PWCLI="npx playwright-cli" (run from the folder where @playwright/cli is installed) · BASE · TEST_KEY
#   F_OK F_WARN F_EDGE... = mock file names of the track (set by the caller, see bottom of this file)
set -u
HW=$(cd "$(dirname "$0")/.." && pwd)
EV=$HW/test/evidence/exploration; mkdir -p "$EV"
BASE=${BASE:-http://127.0.0.1:3430}; KEY=${TEST_KEY:-hw-test-key}
PWCLI=${PWCLI:-npx playwright-cli}
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
JPEG_B64='/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/yQALCAABAAEBAREA/8wABgAQEAX/2gAIAQEAAD8A0s8g/9k='
mk() { echo "$JPEG_B64" | base64 -d > "$TMP/$1"; echo "$TMP/$1"; }
c() { echo "\$ playwright-cli $*" >> "$LOG"; $PWCLI -s=ex "$@" 2>&1 | grep -v -E '^\s*$|Snapshot\]|^### Ran Playwright code|^```' | sed 's/^/    /' >> "$LOG"; }
ev() { c eval "$1"; }
reset() { echo "\$ POST /api/test/reset -> $(curl -s -X POST -H "X-Test-Key: $KEY" "$BASE/api/test/reset")" >> "$LOG"; }
pause() { echo "\$ POST /api/test/dispatcher paused=$1 -> $(curl -s -X POST -H "X-Test-Key: $KEY" -H 'Content-Type: application/json' -d "{\"paused\":$1}" "$BASE/api/test/dispatcher")" >> "$LOG"; }
login() { c goto "$BASE/login"; c fill '[data-testid=login-username]' "$1"; c fill '[data-testid=login-password]' "${2:-Hw-test-pass}"; c click '[data-testid=login-submit]'; sleep 1.2; ev "() => location.pathname + ' | login-error=' + (document.querySelector('[data-testid=login-error]')?.textContent||'')"; }
logout() { c cookie-clear; }
send() { c goto "$BASE/submit"; [ "${URG:-0}" = 1 ] && c check '[data-testid=submit-urgent]'; c click '[data-testid=submit-files]'; c upload "$@"; c click '[data-testid=submit-send]'; sleep 1.2
  ev "() => 'submit-ok=' + (document.querySelector('[data-testid=submit-ok]')?.textContent||'') + ' | submit-error=' + (document.querySelector('[data-testid=submit-error]')?.textContent||'')"; }
rows() { sleep "${1:-3}"; c goto "$BASE/results"; ev "() => [...document.querySelectorAll('[data-testid=result-row]')].map(r => r.dataset.item+':'+r.dataset.status+':orig='+r.dataset.originalStatus+':seq='+r.dataset.seq+':att='+r.dataset.attempts).join(' | ') || '(no rows)'"; }
start() { LOG=$EV/$1.log; echo "# $1 · $(date -u +%FT%TZ) · $BASE" > "$LOG"; $PWCLI -s=ex close >/dev/null 2>&1; c open "$BASE/login"; reset; }
shot() { c screenshot --filename="$EV/$1.png"; }

# ---------------- CH-1 บัญชี การเข้าสู่ระบบ และสิทธิ์ตามบทบาท
start CH-1
login staff1 wrong-pass
login '' ''
login STAFF1                                         # ตัวพิมพ์ใหญ่
login staff1
for p in /telemetry /report /results /submit; do c goto "$BASE$p"; ev "() => '$p -> ' + location.pathname"; done
login admin1; for p in /submit /results /report /telemetry; do c goto "$BASE$p"; ev "() => 'admin1 $p -> ' + location.pathname"; done
login reviewer1; c goto "$BASE/telemetry"; ev "() => 'reviewer1 /telemetry -> ' + location.pathname"
logout; c goto "$BASE/results"; ev "() => 'หลังล้าง cookie /results -> ' + location.pathname"
shot CH-1

# ---------------- CH-2 การส่งชุด: ขนาด ชนิด ชื่อไฟล์ และงานด่วน
start CH-2
login staff1
c goto "$BASE/submit"; c click '[data-testid=submit-send]'; sleep 1; ev "() => 'ชุดว่าง: submit-error=' + document.querySelector('[data-testid=submit-error]').textContent"
printf 'not an image' > "$TMP/fake.jpg"; send "$TMP/fake.jpg"               # ข้อความล้วนแต่นามสกุล .jpg
send "$(mk "$(echo "$F_OK" | tr a-z A-Z)")"                                  # ชื่อตัวพิมพ์ใหญ่ .JPG
send "$(mk "ภาพ ทดสอบ $F_OK")"                                               # ชื่อไทยและช่องว่าง
send "$(mk "$F_OK")" "$(mk "$F_OK")"                                         # ชื่อซ้ำในชุดเดียว
URG=1 send $(for i in 1 2 3 4 5 6; do mk "u${i}_$F_OK"; done)
rows 3
shot CH-2

# ---------------- CH-3 กติกาสถานะ การชนกันของกติกา และการแสดงผลตัวเลข
start CH-3
login staff1
send $(for f in $F_EDGE; do mk "$f"; done)
login reviewer1; rows 4
ev "() => [...document.querySelectorAll('[data-testid=result-row]')].slice(0,3).map(r => r.innerText.replace(/\\s+/g,' ')).join(' || ')"
shot CH-3

# ---------------- CH-4 การแก้ผล ประวัติ และรายงานรายวัน
start CH-4
login staff1; send "$(mk "$F_WARN")" "$(mk "$F_OK")"; login reviewer1; rows 3
c click '[data-testid=result-row][data-status=WARN] [data-testid=override-open]'
c select '[data-testid=override-status]' OK
c fill '[data-testid=override-reason]' '          '; c click '[data-testid=override-submit]'; sleep 1
ev "() => 'เหตุผลช่องว่าง 10 ตัว: override-error=' + document.querySelector('[data-testid=override-error]').textContent"
c fill '[data-testid=override-reason]' 'ตรวจซ้ำแล้ว'; c click '[data-testid=override-submit]'; sleep 1
ev "() => 'เหตุผล \"ตรวจซ้ำแล้ว\" (JS length ' + 'ตรวจซ้ำแล้ว'.length + ', ตัวที่เห็น ' + [...new Intl.Segmenter('th',{granularity:'grapheme'}).segment('ตรวจซ้ำแล้ว')].length + '): override-error=' + document.querySelector('[data-testid=override-error]').textContent"
rows 2
c goto "$BASE/report"; ev "() => [...document.querySelectorAll('[data-testid=report-row]')].map(r => r.dataset.unit+' rate='+r.dataset.okRate+' alert='+r.dataset.alert+' total='+r.dataset.total).join(' | ') + ' | date=' + document.querySelector('[data-testid=report-date]').value"
c fill '[data-testid=report-date]' '2026-12-20'; sleep 1.5
ev "() => 'เปลี่ยนวันเป็น 2026-12-20: ' + location.search + ' | ' + [...document.querySelectorAll('[data-testid=report-row]')].map(r => r.dataset.unit+' rate='+r.dataset.okRate+' total='+r.dataset.total).join(' | ')"
c goto "$BASE/report?date=2099-01-01"; ev "() => 'วันอนาคต: ' + [...document.querySelectorAll('[data-testid=report-row]')].map(r => r.dataset.unit+' rate='+r.dataset.okRate+' total='+r.dataset.total).join(' | ')"
c goto "$BASE/report?date=not-a-date"; ev "() => 'วันที่ผิดรูปแบบ: ' + document.title + ' | ' + (document.querySelector('[data-testid=report-date]')?.value||'(ไม่มีช่องวันที่)')"
shot CH-4

# ---------------- CH-5 คิว Dispatcher และหน้า telemetry
start CH-5
pause true
login staff1; send $(for i in 1 2 3; do mk "n${i}_$F_OK"; done); URG=1 send $(for i in 1 2; do mk "u${i}_$F_OK"; done)
login admin1; c goto "$BASE/telemetry"; ev "() => 'หยุดอยู่: telemetry-pending=' + document.querySelector('[data-testid=telemetry-pending]').textContent"
login reviewer1; rows 1
pause false; rows 3
login admin1; c goto "$BASE/telemetry"; ev "() => 'เปิดแล้ว: pending=' + document.querySelector('[data-testid=telemetry-pending]').textContent + ' | ' + [...document.querySelectorAll('[data-testid=upstream-row]')].map(r => r.dataset.upstream+' '+r.dataset.state+' '+r.dataset.count).join(' | ')"
shot CH-5
$PWCLI -s=ex close >/dev/null 2>&1
echo "logs: $EV"
