import { z } from "zod";

export const createSaleSchema = z.object({
  cart: z
    .array(
      z.object({
        id: z.string().min(1, "Produto sem identificador"),
        quantity: z.number().positive("Quantidade deve ser maior que zero"),
      }),
    )
    .min(1, "Carrinho vazio"),
  payments: z
    .array(
      z.object({
        method: z.string().min(1, "Forma de pagamento obrigatória"),
        value: z.number().positive("Valor do pagamento deve ser maior que zero"),
      }),
    )
    .default([]),
  customerId: z.string().min(1).nullable().optional(),
  deliveryOrderId: z.string().min(1).optional(),
  delivery: z
    .object({
      customerName: z.string().trim().min(2, "Informe o nome de quem recebe").max(80, "Nome longo demais"),
      phone: z.string().trim().min(8, "Informe o telefone").max(20, "Telefone longo demais"),
      address: z.string().trim().min(5, "Informe o endereço").max(180, "Endereço longo demais"),
      note: z.string().trim().max(180, "Observação longa demais").optional().default(""),
      deliveryFee: z.number().int().nonnegative().max(100_000_00).optional().default(0),
    })
    .optional(),
});

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida");
const clock = z.string().regex(/^\d{2}:\d{2}$/, "Horário inválido");

export const saleHistorySchema = z.object({
  from: day,
  to: day,
  fromTime: clock,
  toTime: clock,
  product: z.string().trim().max(80, "Nome do produto longo demais").optional().default(""),
});

export const updateSaleSchema = z.object({
  items: z
    .array(
      z.object({
        productId: z.string().min(1, "Produto sem identificador"),
        quantity: z.number().positive("Quantidade deve ser maior que zero"),
      }),
    )
    .min(1, "A venda precisa de um item"),
});

export type CreateSaleInput = z.infer<typeof createSaleSchema>;
