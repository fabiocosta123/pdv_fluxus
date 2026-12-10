import { createHmac, timingSafeEqual } from "crypto";
import { AppError } from "@/modules/shared/errors";

const SKEW_MS = 5 * 60 * 1000;

export function deliverySyncSecret() {
  const secret = process.env.PDV_SYNC_SECRET?.trim();
  if (!secret) {
    throw new AppError("A integração com o aplicativo ainda não está configurada", 503);
  }
  return secret;
}

export function signDeliveryBody(secret: string, body: string, timestamp: string) {
  return createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
}

export function assertDeliverySignature(request: Request, rawBody: string) {
  const secret = deliverySyncSecret();
  const timestamp = request.headers.get("x-timestamp") ?? "";
  const signature = request.headers.get("x-signature") ?? "";
  const sentAt = Number(timestamp);
  if (!Number.isFinite(sentAt) || Math.abs(Date.now() - sentAt) > SKEW_MS) {
    throw new AppError("Assinatura do aplicativo vencida", 401);
  }
  const expected = signDeliveryBody(secret, rawBody, timestamp);
  const left = Buffer.from(expected, "hex");
  const right = Buffer.from(signature.replace(/^sha256=/, ""), "hex");
  if (left.length === 0 || left.length !== right.length || !timingSafeEqual(left, right)) {
    throw new AppError("Assinatura do aplicativo inválida", 401);
  }
}
