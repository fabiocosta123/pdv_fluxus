import { describe, expect, it } from "vitest";
import {
  createAppOrderSchema,
  formatDeliveryAddress,
  mapSignaledPayment,
} from "./schema";

describe("APP order wire mapping", () => {
  it("maps CASH to MONEY", () => {
    expect(mapSignaledPayment("CASH")).toBe("MONEY");
    expect(mapSignaledPayment("PIX")).toBe("PIX");
  });

  it("formats delivery address", () => {
    expect(
      formatDeliveryAddress("DELIVERY", {
        street: "Rua A",
        number: "10",
        district: "Centro",
        city: "SP",
        state: "SP",
        zip: "01001000",
        complement: null,
      }),
    ).toContain("Rua A");
  });

  it("accepts APP order payload shape from Delivery docs", () => {
    const parsed = createAppOrderSchema.parse({
      source: "APP",
      externalOrderId: "del_1",
      customerName: "Ana",
      customerPhone: "11999990000",
      paymentMethodSignaled: "CASH",
      fulfillmentMode: "DELIVERY",
      address: {
        street: "Rua A",
        number: "10",
        district: "Centro",
        city: "São Paulo",
        state: "SP",
        zip: "01001000",
        complement: null,
      },
      notes: null,
      totalCents: 900,
      items: [
        {
          externalProductId: "sku-1",
          name: "Pão",
          unitPriceCents: 450,
          quantity: 2,
          notes: null,
        },
      ],
      pixPrepaid: false,
    });
    expect(parsed.source).toBe("APP");
    expect(parsed.items).toHaveLength(1);
  });

  it("rejects DELIVERY without address", () => {
    const result = createAppOrderSchema.safeParse({
      source: "APP",
      externalOrderId: "del_1",
      customerName: "Ana",
      customerPhone: "11999990000",
      paymentMethodSignaled: "PIX",
      fulfillmentMode: "DELIVERY",
      address: null,
      totalCents: 100,
      items: [
        {
          externalProductId: "sku-1",
          name: "Pão",
          unitPriceCents: 100,
          quantity: 1,
        },
      ],
    });
    expect(result.success).toBe(false);
  });
});
