# Delivery APP ↔ Fluxus integration

Pair each Fluxus store instance with one `delivery_pdv` deploy. Contract source of truth: Delivery `docs/api.md` (PR against that repo).

## HMAC

- Secret: `PDV_SYNC_SECRET` (same value on both sides)
- Headers: `x-timestamp` (unix ms), `x-signature: sha256=<hex>`
- Payload signed: `` `${timestamp}.${rawBody}` `` (GET uses empty body)
- Max skew: 5 minutes
- Live gate: `DELIVERY_SYNC_ENABLED=true`

## Fluxus endpoints (inbound from Delivery)

| Method | Path | Notes |
|--------|------|-------|
| `GET` | `/api/delivery/catalog` | Active products + APP effective price + stock/available |
| `POST` | `/api/delivery/orders` | `source=APP`, `ABERTO`, **no Sale**; honor `Idempotency-Key` / `externalOrderId` |
| `POST` | `/api/delivery/pix/charges` | MyCredit via existing `modules/pix` |
| `GET` | `/api/delivery/pix/charges/:externalOrderId` | `{ paid, status }` |

Balcão UI keeps using session-auth `/api/delivery` (unchanged).

## Outbound webhook

On APP order status changes (`ABERTO` / `PAGO` / `ENTREGUE` / `CANCELADO`):

`POST {APP_BASE_URL}/api/integration/webhooks/pdv` with HMAC body:

```json
{
  "externalOrderId": "del_…",
  "pdvDeliveryOrderId": "cuid_…",
  "status": "PAGO",
  "at": "2026-12-10T12:05:00.000Z"
}
```

## Business rule

APP orders land on the Delivery card only. Sale is created later at **Frente de Caixa → Pedidos** when the courier returns.
