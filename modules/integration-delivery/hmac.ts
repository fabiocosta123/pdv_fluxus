import { createHmac, timingSafeEqual } from "crypto";

/** Same algorithm as delivery_pdv: hex(hmac_sha256(secret, `${timestamp}.${rawBody}`)). */
export function signBody(secret: string, body: string, timestamp: string): string {
  return createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
}

export function verifyHmac(opts: {
  secret: string;
  body: string;
  timestamp: string;
  signature: string;
  maxSkewMs?: number;
  nowMs?: number;
}): boolean {
  const maxSkew = opts.maxSkewMs ?? 5 * 60 * 1000;
  const ts = Number(opts.timestamp);
  if (!Number.isFinite(ts)) return false;
  const now = opts.nowMs ?? Date.now();
  if (Math.abs(now - ts) > maxSkew) return false;

  const expected = signBody(opts.secret, opts.body, opts.timestamp);
  const givenHex = opts.signature.replace(/^sha256=/i, "");
  try {
    const a = Buffer.from(expected, "hex");
    const b = Buffer.from(givenHex, "hex");
    if (a.length === 0 || a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  } catch {
    return false;
  }
}
