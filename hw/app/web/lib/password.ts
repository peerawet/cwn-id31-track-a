import { scrypt, randomBytes, timingSafeEqual } from "crypto";

const N = 16384;
function kdf(pw: string, salt: Buffer, n: number): Promise<Buffer> {
  return new Promise((res, rej) => scrypt(pw, salt, 32, { N: n }, (e, k) => (e ? rej(e) : res(k))));
}

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const h = await kdf(pw, salt, N);
  return `scrypt$${N}$${salt.toString("hex")}$${h.toString("hex")}`;
}

export async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [alg, n, salt, hash] = stored.split("$");
  if (alg !== "scrypt" || !salt || !hash) return false;
  const want = Buffer.from(hash, "hex");
  const got = await kdf(pw, Buffer.from(salt, "hex"), Number(n));
  return got.length === want.length && timingSafeEqual(got, want);
}
