import { z } from "zod";

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida");

export const createPromotionSchema = z
  .object({
    name: z.string().trim().min(2, "Informe o nome").max(80, "Nome longo demais"),
    kind: z.enum(["PROMOCAO", "CAMPANHA"]),
    mode: z.enum(["VALOR", "PORCENTAGEM"]),
    amount: z.number().int().positive("Informe o desconto").max(100_000_000),
    minQuantity: z.number().positive("Quantidade inválida").max(999999).optional(),
    startsOn: day,
    endsOn: day,
    productIds: z.array(z.string().min(1)).min(1, "Inclua um produto").max(200),
  })
  .superRefine((data, ctx) => {
    if (data.endsOn < data.startsOn) {
      ctx.addIssue({ code: "custom", message: "O término é antes do início", path: ["endsOn"] });
    }
    if (data.kind === "CAMPANHA" && !(data.minQuantity && data.minQuantity > 0)) {
      ctx.addIssue({
        code: "custom",
        message: "Informe a partir de quantas unidades",
        path: ["minQuantity"],
      });
    }
    if (data.mode === "PORCENTAGEM" && data.amount > 100) {
      ctx.addIssue({ code: "custom", message: "A porcentagem vai até 100", path: ["amount"] });
    }
    if (new Set(data.productIds).size !== data.productIds.length) {
      ctx.addIssue({ code: "custom", message: "Produto repetido", path: ["productIds"] });
    }
  });
