import { test } from "node:test";
import assert from "node:assert/strict";
import { toAnswer, decide, limits, urgentBatchAllowed, reasonValid } from "../lib/rules.ts";
import { okRateText, alertAttr, bangkokDay } from "../lib/report.ts";

const st = (f: string, bug = "0") => decide(toAnswer(f), limits(bug));

const CASES: [string, string][] = [
  ["r11_w1_p1","OK"],["r11_w2_p1","WARN"],["r11_w3_p1","ALERT"],["r11_w4_p1","ALERT"],
  ["r11_w1_p3","OK"],["r11_w1_p4","WARN"],["r11_w1_p5","WARN"],
  ["r4_w1_p1","ALERT"],["r5_w1_p1","WARN"],["r6_w1_p1","WARN"],["r7_w1_p1","WARN"],
  ["r8_w1_p1","OK"],["r9_w1_p1","OK"],
  ["r0_w0_p0","INVALID"],["r0_w1_p0","ALERT"],["r0_w1_p1","ALERT"],
  ["r37_w1_p1","OK"],["r38_w1_p1","OK"],["r39_w1_p1","INVALID"],
  ["r39_w3_p0","INVALID"],["r6_w3_p1","ALERT"],["r7_w2_p4","WARN"],["r11_w3_p4","ALERT"],
  ["slide","OK"],["r11_w1_p1_a","OK"],["r11_w1_p1_fail2","OK"],
];
for (const [n, s] of CASES) test(`${n}.jpg → ${s}`, () => assert.equal(st(n + ".jpg"), s));

test("BUG_MODE=1 เปลี่ยนเฉพาะ limits", () => {
  assert.equal(st("r11_w3_p1.jpg", "1"), "WARN");
  assert.equal(st("r38_w1_p1.jpg", "1"), "INVALID");
  assert.equal(urgentBatchAllowed(6, limits("1")), true);
  assert.equal(st("r11_w2_p1.jpg", "1"), "WARN");
});

test("G3 ด่วน 4·5·6", () => {
  assert.deepEqual([4,5,6].map(n => urgentBatchAllowed(n, limits("0"))), [true,true,false]);
});

test("G8 เหตุผล", () => {
  assert.equal(reasonValid("ตรวจซ้ำแล"), false);
  assert.equal(reasonValid("ตรวจซ้ำแล้"), true);
  assert.equal(reasonValid("ตรวจซ้ำแล้ว"), true);
  assert.equal(reasonValid("  ตรวจซ้ำแล  "), false);
});

test("G9 อัตราปกติ", () => {
  assert.equal(okRateText({ok:1,warn:2,alert:0}), "33.3");
  assert.equal(okRateText({ok:1,warn:15,alert:0}), "6.3");
  assert.equal(okRateText({ok:2,warn:1,alert:0}), "66.7");
  assert.equal(okRateText({ok:0,warn:0,alert:0}), "NA");
  assert.equal(alertAttr({ok:0,warn:0,alert:0}), "none");
  assert.equal(okRateText({ok:1,warn:1,alert:0}), "50.0");
  assert.equal(okRateText({ok:2,warn:0,alert:0}), "100.0");
});

test("G10 สีแดง", () => {
  assert.deepEqual([okRateText({ok:51,warn:22,alert:0}), alertAttr({ok:51,warn:22,alert:0})], ["69.9","red"]);
  assert.deepEqual([okRateText({ok:7,warn:3,alert:0}), alertAttr({ok:7,warn:3,alert:0})], ["70.0","none"]);
  assert.deepEqual([okRateText({ok:47,warn:20,alert:0}), alertAttr({ok:47,warn:20,alert:0})], ["70.1","none"]);
});

test("G9 ขอบวัน Asia/Bangkok", () => {
  assert.equal(bangkokDay("2026-12-20T16:59:59Z"), "2026-12-20");
  assert.equal(bangkokDay("2026-12-20T17:00:00Z"), "2026-12-21");
});
