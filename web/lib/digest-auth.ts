import { createHash, createHmac, timingSafeEqual } from "node:crypto";

// The database holds only the token digest. Sign a short-lived, purpose-bound request.
export function validCron(header: string | null, token: string | undefined, now = Date.now()) {
  const parts = /^Digest (\d{10})\.([a-f0-9]{64})$/.exec(header ?? "");
  if (!token || !parts || Math.abs(now / 1000 - Number(parts[1])) > 60) return false;
  const key = createHash("sha256").update(token).digest("hex");
  const expected = createHmac("sha256", key).update("kkomafit:POST:/api/digest:" + parts[1]).digest();
  return timingSafeEqual(expected, Buffer.from(parts[2], "hex"));
}
