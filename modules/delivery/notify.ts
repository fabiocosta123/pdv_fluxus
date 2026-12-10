import { signDeliveryBody } from "./signature";

type DeliveryNotice = {
  id: string;
  externalOrderId: string | null;
  status: string;
};

export function notifyDeliveryStatus(order: DeliveryNotice) {
  const base = process.env.DELIVERY_APP_URL?.replace(/\/$/, "");
  const secret = process.env.PDV_SYNC_SECRET?.trim();
  if (!base || !secret || !order.externalOrderId) return;

  const body = JSON.stringify({
    externalOrderId: order.externalOrderId,
    pdvDeliveryOrderId: order.id,
    status: order.status,
    at: new Date().toISOString(),
  });
  const timestamp = String(Date.now());
  const signature = signDeliveryBody(secret, body, timestamp);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);
  void fetch(`${base}/api/integration/webhooks/pdv`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-timestamp": timestamp,
      "x-signature": `sha256=${signature}`,
    },
    body,
    signal: controller.signal,
  })
    .catch(() => undefined)
    .finally(() => clearTimeout(timer));
}
