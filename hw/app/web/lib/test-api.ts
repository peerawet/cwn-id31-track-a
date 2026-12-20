// ตัวกั้น API ทดสอบ (DESIGN §9.3): ต้องมี ENABLE_TEST_API=1 และ X-Test-Key ถูก
export function denyTestApi(req: Request): Response | null {
  if (process.env.ENABLE_TEST_API !== "1") return Response.json({ error: "not found" }, { status: 404 });
  const key = process.env.TEST_KEY;
  if (!key || req.headers.get("x-test-key") !== key) return Response.json({ error: "forbidden" }, { status: 403 });
  return null;
}
