import { deliverySyncEnabled, readAppBaseUrl, readSyncSecret } from "./config";
import { signBody } from "./hmac";

export type DeliveryStatusWire = "ABERTO" | "PAGO" | "ENTREGUE" | "CANCELADO";

export type NotifyDeliveryStatusInput = {
  externalOrderId: string;
  pdvDeliveryOrderId: string;
  status: DeliveryStatusWire;
  at?: string;
};

/**
 * POST {APP_BASE_URL}/api/integration/webhooks/pdv with HMAC.
 * No-ops when sync is off or APP_BASE_URL / secret missing. Never throws to callers.
 */
export async function notifyDeliveryStatus(input: NotifyDeliveryStatusInput): Promise<void> {
  try {
    if (!deliverySyncEnabled()) return;
    const secret = readSyncSecret();
    const baseUrl = readAppBaseUrl();
    if (!secret || !baseUrl || !input.externalOrderId) return;

    const body = JSON.stringify({
      externalOrderId: input.externalOrderId,
      pdvDeliveryOrderId: input.pdvDeliveryOrderId,
      status: input.status,
      at: input.at ?? new Date().toISOString(),
    });
    const timestamp = String(Date.now());
    const signature = signBody(secret, body, timestamp);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const response = await fetch(`${baseUrl}/api/integration/webhooks/pdv`, {
        method: "POST",
        headers: {
          accept: "application/json",
          "content-type": "application/json",
          "x-timestamp": timestamp,
          "x-signature": `sha256=${signature}`,
        },
        body,
        signal: controller.signal,
      });
      if (!response.ok) {
        const text = await response.text().catch(() => "");
        console.error(
          `[delivery-webhook] ${response.status} for ${input.externalOrderId}: ${text || response.statusText}`,
        );
      }
    } finally {
      clearTimeout(timer);
    }
  } catch (error) {
    console.error("[delivery-webhook] failed", error);
  }
}

export async function notifyIfAppOrder(order: {
  id: string;
  externalOrderId: string | null;
  status: DeliveryStatusWire;
}) {
  if (!order.externalOrderId) return;
  await notifyDeliveryStatus({
    externalOrderId: order.externalOrderId,
    pdvDeliveryOrderId: order.id,
    status: order.status,
  });
}
