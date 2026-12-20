// Next.js เรียก register() ครั้งเดียวตอน server เริ่ม: เริ่ม Dispatcher ใน service web (DESIGN §1, §6)
// ใช้รูปแบบ if (NEXT_RUNTIME === "nodejs") ตามเอกสาร Next.js เพื่อไม่ให้ pg/fs ถูก bundle เข้า edge
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.DISPATCHER_DISABLED !== "1") {
    const { startDispatcher } = await import("./lib/dispatcher");
    const start = async (tries: number): Promise<void> => {
      try {
        await startDispatcher();
      } catch (e) {
        // DB ยังไม่พร้อม: ลองใหม่ ไม่ทำให้ server ล้ม
        console.error(`[dispatcher] start failed (${(e as Error).message}); retry in 2 s`);
        if (tries < 300) setTimeout(() => void start(tries + 1), 2000);
      }
    };
    void start(0);
  }
}
