import { z } from "zod";

const item = z.object({
  productId: z.string().min(1, "Produto sem identificador"),
  quantity: z.number().positive("Quantidade deve ser maior que zero"),
});

export const createDeliverySchema = z.object({
  customerName: z.string().trim().min(2, "Informe o nome").max(80, "Nome longo demais"),
  phone: z.string().trim().min(8, "Informe o telefone").max(20, "Telefone longo demais"),
  address: z.string().trim().min(5, "Informe o endereço").max(180, "Endereço longo demais"),
  note: z.string().trim().max(180, "Observação longa demais").optional().default(""),
  deliveryFee: z.number().int().nonnegative().max(100_000_00).optional().default(0),
  cashReceived: z.number().int().nonnegative().max(100_000_00).nullable().optional(),
  paymentMethod: z.enum(["MONEY", "PIX", "DEBIT", "CREDIT"]),
  items: z.array(item).min(1, "Inclua um produto"),
});

export const updateDeliverySchema = z.object({
  status: z.enum(["ENTREGUE", "CANCELADO", "SAIU"]),
});
