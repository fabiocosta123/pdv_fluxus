import { AppError } from "@/modules/shared/errors";

export function deliverySyncEnabled() {
  return process.env.DELIVERY_SYNC_ENABLED?.trim().toLowerCase() === "true";
}

export function readSyncSecret() {
  return process.env.PDV_SYNC_SECRET?.trim() || "";
}

export function readAppBaseUrl() {
  return (process.env.APP_BASE_URL ?? "").trim().replace(/\/$/, "");
}

/** Live APP integration routes require DELIVERY_SYNC_ENABLED + shared secret. */
export function requireDeliveryIntegration() {
  if (!deliverySyncEnabled()) {
    throw new AppError("Integração Delivery desabilitada", 503);
  }
  const secret = readSyncSecret();
  if (!secret) {
    throw new AppError("PDV_SYNC_SECRET não configurado", 503);
  }
  return secret;
}
