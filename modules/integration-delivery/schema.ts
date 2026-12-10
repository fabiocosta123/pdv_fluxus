import { z } from "zod";

const addressSchema = z
  .object({
    street: z.string().trim().min(1).max(120),
    number: z.string().trim().min(1).max(20),
    district: z.string().trim().min(1).max(80),
    city: z.string().trim().min(1).max(80),
    state: z.string().trim().min(2).max(2),
    zip: z.string().trim().min(8).max(12),
    complement: z.string().trim().max(80).nullable().optional(),
  })
  .nullable()
  .optional();

const appOrderItemSchema = z.object({
  externalProductId: z.string().min(1),
  name: z.string().trim().min(1).max(120),
  unitPriceCents: z.number().int().nonnegative(),
  quantity: z.number().positive(),
  notes: z.string().trim().max(180).nullable().optional(),
});

export const createAppOrderSchema = z
  .object({
    source: z.literal("APP"),
    externalOrderId: z.string().min(1).max(120),
    customerName: z.string().trim().min(2).max(80),
    customerPhone: z.string().trim().min(8).max(20),
    paymentMethodSignaled: z.enum(["PIX", "CASH", "DEBIT", "CREDIT"]),
    fulfillmentMode: z.enum(["DELIVERY", "PICKUP"]).optional().default("DELIVERY"),
    address: addressSchema,
    notes: z.string().trim().max(180).nullable().optional(),
    totalCents: z.number().int().nonnegative(),
    items: z.array(appOrderItemSchema).min(1),
    pixPrepaid: z.boolean().optional().default(false),
  })
  .superRefine((value, ctx) => {
    if (value.fulfillmentMode === "DELIVERY" && !value.address) {
      ctx.addIssue({
        code: "custom",
        path: ["address"],
        message: "Endereço obrigatório para entrega",
      });
    }
  });

export const createAppPixChargeSchema = z.object({
  externalOrderId: z.string().min(1).max(120),
  amountCents: z.number().int().min(35),
  customerName: z.string().trim().max(80).optional(),
  customerPhone: z.string().trim().max(20).optional(),
  channel: z.literal("APP").optional().default("APP"),
});

export type CreateAppOrderInput = z.infer<typeof createAppOrderSchema>;
export type CreateAppPixChargeInput = z.infer<typeof createAppPixChargeSchema>;

export function mapSignaledPayment(
  method: CreateAppOrderInput["paymentMethodSignaled"],
): "MONEY" | "PIX" | "DEBIT" | "CREDIT" {
  if (method === "CASH") return "MONEY";
  return method;
}

export function formatDeliveryAddress(
  fulfillmentMode: CreateAppOrderInput["fulfillmentMode"],
  address: CreateAppOrderInput["address"],
): string {
  if (fulfillmentMode === "PICKUP" || !address) return "Retirada na loja";
  const parts = [
    address.street,
    address.number,
    address.complement || null,
    address.district,
    `${address.city}/${address.state}`,
    address.zip,
  ].filter((part): part is string => Boolean(part && String(part).trim()));
  return parts.join(", ");
}
