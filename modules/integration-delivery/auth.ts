import { AppError } from "@/modules/shared/errors";
import { requireDeliveryIntegration } from "./config";
import { verifyHmac } from "./hmac";

/**
 * Verify inbound HMAC from Delivery APP.
 * GET uses empty rawBody (matches delivery_pdv signedPdvFetch).
 */
export function assertDeliveryHmac(request: Request, rawBody: string) {
  const secret = requireDeliveryIntegration();
  const timestamp = request.headers.get("x-timestamp");
  const signature = request.headers.get("x-signature");
  const ok = verifyHmac({
    secret,
    body: rawBody,
    timestamp: timestamp ?? "",
    signature: signature ?? "",
  });
  if (!ok) {
    throw new AppError("Assinatura HMAC inválida", 401);
  }
}

export async function readSignedJson(request: Request): Promise<{ rawBody: string; body: unknown }> {
  const rawBody = await request.text();
  assertDeliveryHmac(request, rawBody);
  if (!rawBody) return { rawBody, body: {} };
  try {
    return { rawBody, body: JSON.parse(rawBody) as unknown };
  } catch {
    throw new AppError("JSON inválido", 400);
  }
}
