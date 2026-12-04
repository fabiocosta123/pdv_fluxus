import { z } from "zod";
import { EXPENSE_CATEGORIES, type ExpenseCategoryId } from "./labels";

const categoryIds = EXPENSE_CATEGORIES.map((item) => item.id) as [
  ExpenseCategoryId,
  ...ExpenseCategoryId[],
];

const dueDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Vencimento inválido");
const payMethod = z.enum(["DINHEIRO", "PIX", "DEBITO", "CREDITO"]);

export const createExpenseSchema = z
  .object({
    description: z.string().trim().min(2, "Informe a descrição"),
    category: z.enum(categoryIds),
    amount: z.number().int().positive("Informe o valor"),
    dueDate,
    note: z.string().trim().max(200).optional(),
    payNow: z.boolean().optional(),
    method: payMethod.optional(),
    recurrence: z.enum(["NONE", "MONTHLY", "DAILY"]).optional().default("NONE"),
    occurrences: z.number().int().optional(),
  })
  .refine((data) => !data.payNow || Boolean(data.method), "Informe como a despesa foi paga")
  .refine((data) => data.recurrence === "NONE" || data.recurrence == null || data.occurrences != null, "Informe por quanto tempo a conta se repete")
  .refine(
    (data) => data.recurrence !== "MONTHLY" || (data.occurrences != null && data.occurrences >= 2 && data.occurrences <= 36),
    "A recorrência mensal vai de 2 a 36 meses",
  )
  .refine(
    (data) => data.recurrence !== "DAILY" || (data.occurrences != null && data.occurrences >= 2 && data.occurrences <= 366),
    "A recorrência diária vai de 2 a 366 dias",
  );

export const payExpenseSchema = z.object({
  method: payMethod,
  amount: z.number().int().positive("Informe o valor da baixa").optional(),
});

export const financePeriodSchema = z.object({
  from: dueDate,
  to: dueDate,
});

export const payableListSchema = z.object({
  status: z.enum(["PENDING", "PAID", "ALL"]).default("PENDING"),
});

export const receivableListSchema = z.object({
  status: z.enum(["OPEN", "PAID"]).default("OPEN"),
});

export const settleReceivableSchema = z
  .object({
    amount: z.number().int().positive("Informe o valor da conta"),
    method: z.enum(["DINHEIRO", "PIX", "DEBITO", "CREDITO"]),
    paidOn: dueDate,
    interest: z.number().int().nonnegative("Juros inválido").optional(),
    discount: z.number().int().nonnegative("Desconto inválido").optional(),
  })
  .refine((data) => (data.discount ?? 0) <= data.amount, "Desconto maior que o valor da conta");
