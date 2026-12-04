import { CashMovementType, ExpenseStatus, PaymentMethod, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { mapPaymentMethod, paymentMethodLabel } from "@/modules/sales/payment-method";
import { AppError } from "@/modules/shared/errors";
import { parse } from "@/modules/shared/validation";
import { openAccountDates, receiveCustomerPayment } from "@/modules/customers/service";
import { expenseCategoryLabel } from "./labels";
import { monthWindow } from "./projection";
import {
  createExpenseSchema,
  financePeriodSchema,
  payExpenseSchema,
  payableListSchema,
  receivableListSchema,
  settleReceivableSchema,
} from "./schema";
import type {
  FinanceDueDay,
  FinanceExpense,
  FinanceReceipt,
  FinanceReceivable,
  FinanceSummary,
} from "./types";

const STORE_TIMEZONE = "America/Sao_Paulo";

function storeToday() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: STORE_TIMEZONE }).format(new Date());
}

function periodBounds(from: string, to: string) {
  return {
    start: new Date(`${from}T00:00:00.000-03:00`),
    end: new Date(`${to}T23:59:59.999-03:00`),
  };
}

function addCalendarDays(iso: string, days: number) {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

function spanDays(from: string, to: string) {
  const [fromYear, fromMonth, fromDay] = from.split("-").map(Number);
  const [toYear, toMonth, toDay] = to.split("-").map(Number);
  const start = Date.UTC(fromYear, fromMonth - 1, fromDay);
  const end = Date.UTC(toYear, toMonth - 1, toDay);
  return Math.round((end - start) / 86_400_000) + 1;
}

async function salesResult(start: Date, end: Date) {
  const [sales, items] = await Promise.all([
    prisma.sale.aggregate({
      where: { status: "COMPLETED", createdAt: { gte: start, lte: end } },
      _sum: { total: true },
    }),
    prisma.saleItem.findMany({
      where: { sale: { status: "COMPLETED", createdAt: { gte: start, lte: end } } },
      select: { quantity: true, subtotal: true, product: { select: { costPrice: true } } },
    }),
  ]);

  let cost = 0;
  for (const item of items) {
    cost += Math.round(Number(item.product.costPrice) * Number(item.quantity));
  }

  const salesTotal = sales._sum.total ?? 0;
  return { salesTotal, profit: salesTotal - cost };
}

function dateOnly(value: Date) {
  const year = value.getUTCFullYear();
  const month = String(value.getUTCMonth() + 1).padStart(2, "0");
  const day = String(value.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function addAmount(target: Record<string, number>, method: PaymentMethod | null, amount: number) {
  if (!method || method === "WALLET") return;
  const label = paymentMethodLabel(method);
  target[label] = (target[label] ?? 0) + amount;
}

type ExpenseRow = {
  id: string;
  description: string;
  category: string;
  amount: number;
  paidAmount: number;
  dueDate: Date;
  status: "PENDING" | "PAID";
  method: PaymentMethod | null;
  paidAt: Date | null;
  note: string | null;
  recurrence: string | null;
  recurrenceIndex: number | null;
  recurrenceTotal: number | null;
};

function remainingOf(expense: { amount: number; paidAmount: number }) {
  return Math.max(expense.amount - expense.paidAmount, 0);
}

function toExpense(expense: ExpenseRow): FinanceExpense {
  const recurrence = expense.recurrence === "MONTHLY" || expense.recurrence === "DAILY" ? expense.recurrence : null;
  return {
    id: expense.id,
    description: expense.description,
    category: expense.category,
    categoryLabel: expenseCategoryLabel(expense.category),
    amount: expense.amount,
    paidAmount: expense.paidAmount,
    remaining: remainingOf(expense),
    dueDate: dateOnly(expense.dueDate),
    status: expense.status,
    method: expense.method ? paymentMethodLabel(expense.method) : null,
    paidAt: expense.paidAt?.toISOString() ?? null,
    note: expense.note,
    recurrence,
    recurrenceIndex: expense.recurrenceIndex,
    recurrenceTotal: expense.recurrenceTotal,
  };
}

function shiftDue(iso: string, kind: "NONE" | "MONTHLY" | "DAILY", step: number) {
  if (step === 0 || kind === "NONE") return iso;
  if (kind === "DAILY") return addCalendarDays(iso, step);
  const [year, month, day] = iso.split("-").map(Number);
  const cursor = new Date(Date.UTC(year, month - 1 + step, 1));
  const last = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 0)).getUTCDate();
  const clamped = Math.min(day, last);
  const nextYear = cursor.getUTCFullYear();
  const nextMonth = String(cursor.getUTCMonth() + 1).padStart(2, "0");
  const nextDay = String(clamped).padStart(2, "0");
  return `${nextYear}-${nextMonth}-${nextDay}`;
}


function dueDays(expenses: { dueDate: Date; amount: number }[]): FinanceDueDay[] {
  const grouped = new Map<string, { amount: number; count: number }>();
  for (const expense of expenses) {
    const date = dateOnly(expense.dueDate);
    const current = grouped.get(date) ?? { amount: 0, count: 0 };
    current.amount += expense.amount;
    current.count += 1;
    grouped.set(date, current);
  }

  return [...grouped.entries()]
    .map(([date, value]) => ({ date, amount: value.amount, count: value.count }))
    .sort((left, right) => left.date.localeCompare(right.date));
}

function tightest(days: FinanceDueDay[]) {
  return days.reduce<FinanceDueDay | null>((best, day) => {
    if (!best || day.amount > best.amount || (day.amount === best.amount && day.date < best.date)) {
      return day;
    }
    return best;
  }, null);
}

export async function settleExpenseBalance(
  tx: Prisma.TransactionClient,
  expenseId: string,
  methodInput: string,
) {
  const expense = await tx.expense.findUnique({ where: { id: expenseId } });
  if (!expense || expense.status === ExpenseStatus.PAID || remainingOf(expense) <= 0) return false;
  await registerPayment(tx, expenseId, remainingOf(expense), methodInput);
  return true;
}

async function registerPayment(
  tx: Prisma.TransactionClient,
  expenseId: string,
  amount: number,
  methodInput: string,
) {
  const expense = await tx.expense.findUnique({ where: { id: expenseId } });
  if (!expense) throw new AppError("Despesa não encontrada", 404);
  if (expense.status === ExpenseStatus.PAID) {
    throw new AppError("Despesa já está paga", 409);
  }

  const method = mapPaymentMethod(methodInput);
  if (method === PaymentMethod.WALLET) {
    throw new AppError("Despesa não se paga em carteira", 400);
  }

  const remaining = remainingOf(expense);
  if (amount > remaining) throw new AppError("O valor passa do que falta", 400);

  const paidAt = new Date();
  await tx.expensePayment.create({
    data: { expenseId, amount, method, paidAt },
  });

  const paidAmount = expense.paidAmount + amount;
  return tx.expense.update({
    where: { id: expenseId },
    data: {
      paidAmount,
      status: paidAmount >= expense.amount ? ExpenseStatus.PAID : ExpenseStatus.PENDING,
      method,
      paidAt,
    },
  });
}

export async function getFinanceSummary(fromInput?: string | null, toInput?: string | null): Promise<FinanceSummary> {
  const today = storeToday();
  const data = parse(financePeriodSchema, {
    from: fromInput || `${today.slice(0, 8)}01`,
    to: toInput || today,
  });
  if (data.from > data.to) throw new AppError("A data inicial é maior que a final", 400);

  const { start, end } = periodBounds(data.from, data.to);
  const month = monthWindow(today);
  const monthPeriod = periodBounds(month.from, today);

  const [payments, receipts, walletPayments, paidInPeriod, pendingExpenses, debtors, supplies, monthSales, paidBills] =
    await Promise.all([
    prisma.payment.findMany({
      where: {
        method: { not: PaymentMethod.WALLET },
        sale: { status: "COMPLETED", createdAt: { gte: start, lte: end } },
      },
      select: { method: true, value: true },
    }),
    prisma.customerLedgerEntry.findMany({
      where: {
        type: "PAYMENT",
        OR: [
          {
            paidOn: {
              gte: new Date(`${data.from}T00:00:00.000Z`),
              lte: new Date(`${data.to}T00:00:00.000Z`),
            },
          },
          { paidOn: null, createdAt: { gte: start, lte: end } },
        ],
      },
      select: { method: true, amount: true, interest: true, discount: true },
    }),
    prisma.payment.findMany({
      where: {
        method: PaymentMethod.WALLET,
        sale: { status: "COMPLETED", createdAt: { gte: start, lte: end } },
      },
      select: { value: true },
    }),
    prisma.expensePayment.aggregate({
      where: { paidAt: { gte: start, lte: end } },
      _sum: { amount: true },
    }),
    prisma.expense.findMany({
      where: { status: ExpenseStatus.PENDING },
      select: { amount: true, paidAmount: true, dueDate: true },
    }),
    prisma.customer.aggregate({
      where: { currentDebt: { gt: 0 } },
      _sum: { currentDebt: true },
      _count: { _all: true },
    }),
    prisma.cashMovement.aggregate({
      where: { type: CashMovementType.SUPPLY, createdAt: { gte: start, lte: end } },
      _sum: { amount: true },
    }),
    salesResult(monthPeriod.start, monthPeriod.end),
    prisma.expensePayment.aggregate({
      where: { paidAt: { gte: monthPeriod.start, lte: monthPeriod.end } },
      _sum: { amount: true },
    }),
  ]);

  const inflowByMethod: Record<string, number> = {};
  for (const payment of payments) addAmount(inflowByMethod, payment.method, payment.value);
  for (const receipt of receipts) {
    addAmount(inflowByMethod, receipt.method, receipt.amount + receipt.interest - receipt.discount);
  }

  const inflowTotal = Object.values(inflowByMethod).reduce((sum, value) => sum + value, 0);
  const supplyTotal = supplies._sum.amount ?? 0;

  const openBills = pendingExpenses
    .filter((expense) => dateOnly(expense.dueDate) <= month.to)
    .reduce((sum, expense) => sum + remainingOf(expense), 0);
  const days = dueDays(pendingExpenses.map((expense) => ({ dueDate: expense.dueDate, amount: remainingOf(expense) })));
  const overdue = days.filter((day) => day.date < today);
  const length = spanDays(data.from, data.to);
  const previousTo = addCalendarDays(data.from, -1);
  const previousFrom = addCalendarDays(previousTo, -(length - 1));
  const { start: previousStart, end: previousEnd } = periodBounds(previousFrom, previousTo);
  const [currentSales, previousSales] = await Promise.all([
    salesResult(start, end),
    salesResult(previousStart, previousEnd),
  ]);

  return {
    today,
    from: data.from,
    to: data.to,
    inflowByMethod,
    inflowTotal,
    supplyTotal,
    availableTotal: inflowTotal + supplyTotal,
    walletSold: walletPayments.reduce((sum, payment) => sum + payment.value, 0),
    expensePaid: paidInPeriod._sum.amount ?? 0,
    receivablesTotal: debtors._sum.currentDebt ?? 0,
    receivablesCount: debtors._count._all,
    payablesTotal: pendingExpenses.reduce((sum, expense) => sum + remainingOf(expense), 0),
    payablesCount: pendingExpenses.length,
    overdueTotal: overdue.reduce((sum, day) => sum + day.amount, 0),
    overdueCount: overdue.reduce((sum, day) => sum + day.count, 0),
    tightDay: tightest(days),
    upcoming: days.filter((day) => day.date >= today).slice(0, 5),
    salesTotal: currentSales.salesTotal,
    previousSalesTotal: previousSales.salesTotal,
    profit: currentSales.profit,
    monthOutlook: {
      salesSoFar: monthSales.salesTotal,
      profitSoFar: monthSales.profit,
      bills: openBills + (paidBills._sum.amount ?? 0),
      elapsedDays: month.elapsedDays,
      daysInMonth: month.daysInMonth,
    },
  };
}

export async function listPayables(statusInput?: string | null): Promise<FinanceExpense[]> {
  const { status } = parse(payableListSchema, { status: statusInput || "PENDING" });
  const expenses = await prisma.expense.findMany({
    where: status === "ALL" ? {} : { status },
    orderBy: status === "PAID" ? { paidAt: "desc" } : { dueDate: "asc" },
  });
  return expenses.map(toExpense);
}

export async function listReceivables(): Promise<FinanceReceivable[]> {
  const debtors = await prisma.customer.findMany({
    where: { currentDebt: { gt: 0 } },
    orderBy: { currentDebt: "desc" },
    include: {
      ledger: {
        orderBy: { createdAt: "asc" },
        select: { createdAt: true, balanceAfter: true, type: true, dueDate: true },
      },
    },
  });

  return debtors.map((customer) => {
    const account = openAccountDates(customer.ledger);
    return {
      customerId: customer.id,
      name: customer.name,
      document: customer.document ?? "",
      amount: customer.currentDebt,
      since: account.since,
      dueDate: account.dueDate,
      creditLimit: customer.creditLimit,
      availableCredit:
        customer.creditLimit == null ? null : customer.creditLimit - customer.currentDebt,
    };
  });
}

export async function listReceipts(): Promise<FinanceReceipt[]> {
  const entries = await prisma.customerLedgerEntry.findMany({
    where: { type: "PAYMENT" },
    orderBy: [{ paidOn: "desc" }, { createdAt: "desc" }],
    include: {
      customer: { select: { id: true, name: true, document: true } },
      settledBy: { select: { name: true } },
    },
    take: 200,
  });

  return entries.map((entry) => ({
    id: entry.id,
    customerId: entry.customer.id,
    name: entry.customer.name,
    document: entry.customer.document ?? "",
    amount: entry.amount,
    interest: entry.interest,
    discount: entry.discount,
    received: entry.amount + entry.interest - entry.discount,
    dueDate: entry.dueDate ? dateOnly(entry.dueDate) : null,
    paidOn: entry.paidOn ? dateOnly(entry.paidOn) : null,
    method: entry.method ? paymentMethodLabel(entry.method) : null,
    settledBy: entry.settledBy?.name ?? null,
  }));
}

export async function listReceivableView(statusInput?: string | null) {
  const { status } = parse(receivableListSchema, { status: statusInput || "OPEN" });
  if (status === "PAID") return listReceipts();
  return listReceivables();
}

export async function settleReceivable(customerId: string, input: unknown, userId: string) {
  const data = parse(settleReceivableSchema, input);
  return receiveCustomerPayment(customerId, data, { userId, requireCashier: false });
}

export async function createExpense(input: unknown) {
  const data = parse(createExpenseSchema, input);
  const kind = data.recurrence ?? "NONE";
  const total = kind === "NONE" ? 1 : data.occurrences ?? 1;
  const group = total > 1 ? crypto.randomUUID() : null;

  return prisma.$transaction(async (tx) => {
    let first: Awaited<ReturnType<typeof tx.expense.create>> | null = null;
    for (let index = 0; index < total; index += 1) {
      const due = shiftDue(data.dueDate, kind, index);
      const payThis = Boolean(data.payNow && data.method && index === 0);
      const method = payThis ? mapPaymentMethod(data.method!) : null;
      const paidAt = payThis ? new Date() : null;
      const expense = await tx.expense.create({
        data: {
          description: data.description,
          category: data.category,
          amount: data.amount,
          dueDate: new Date(`${due}T00:00:00.000Z`),
          note: data.note || null,
          paidAmount: payThis ? data.amount : 0,
          status: payThis ? ExpenseStatus.PAID : ExpenseStatus.PENDING,
          method,
          paidAt,
          recurrence: kind === "NONE" ? null : kind,
          recurrenceGroup: group,
          recurrenceIndex: kind === "NONE" ? null : index + 1,
          recurrenceTotal: kind === "NONE" ? null : total,
        },
      });
      if (payThis && method && paidAt) {
        await tx.expensePayment.create({
          data: { expenseId: expense.id, amount: data.amount, method, paidAt },
        });
      }
      first ??= expense;
    }
    if (!first) throw new AppError("Não foi possível lançar a despesa", 500);
    return toExpense(first);
  });
}

export async function payExpense(id: string, input: unknown) {
  const data = parse(payExpenseSchema, input);
  const saved = await prisma.$transaction(async (tx) => {
    const expense = await tx.expense.findUnique({ where: { id } });
    if (!expense) throw new AppError("Despesa não encontrada", 404);
    const amount = data.amount ?? remainingOf(expense);
    return registerPayment(tx, id, amount, data.method);
  });
  return toExpense(saved);
}

export async function deleteExpense(id: string) {
  const expense = await prisma.expense.findUnique({
    where: { id },
    include: { cashierSession: { select: { status: true } } },
  });
  if (!expense) throw new AppError("Despesa não encontrada", 404);
  if (expense.cashierSession?.status === "CLOSED") {
    throw new AppError("Despesa ligada a um caixa já fechado", 409);
  }

  await prisma.expense.delete({ where: { id } });
}
