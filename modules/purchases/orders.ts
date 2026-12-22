import { ExpenseStatus, PaymentMethod } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { invalidateCatalogStamp } from "@/modules/catalog/service";
import { normalizeUnit } from "@/modules/catalog/units";
import { AppError } from "@/modules/shared/errors";
import { parse } from "@/modules/shared/validation";
import { settleExpenseBalance } from "@/modules/finance/service";
import { quoteLine } from "./order-line";
import { createPurchaseOrderSchema, receivePurchaseOrderSchema } from "./schema";

const DISCRETE_UNITS = new Set(["un", "pc", "cx", "unidade"]);

function dateOnly(value: Date) {
  const year = value.getUTCFullYear();
  const month = String(value.getUTCMonth() + 1).padStart(2, "0");
  const day = String(value.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

type OrderRow = {
  id: string;
  supplierName: string;
  sellerName: string;
  dueDate: Date;
  deliveryDate: Date;
  paid: boolean;
  total: number;
  receivedAt: Date | null;
  createdAt: Date;
  expense: { status: ExpenseStatus; amount: number; paidAmount: number } | null;
  items: {
    id: string;
    productId: string;
    name: string;
    unit: string;
    quantity: { toString(): string } | number;
    unitCost: number;
    suggestedPrice: number;
    priceGroup: string | null;
    lineTotal: number;
    salePrice: number;
  }[];
};

function toOrder(order: OrderRow) {
  const paid = order.expense ? order.expense.status === ExpenseStatus.PAID : order.paid;
  return {
    id: order.id,
    supplierName: order.supplierName,
    sellerName: order.sellerName,
    dueDate: dateOnly(order.dueDate),
    deliveryDate: dateOnly(order.deliveryDate),
    paid,
    total: order.total,
    receivedAt: order.receivedAt?.toISOString() ?? null,
    expenseRemaining: order.expense ? Math.max(order.expense.amount - order.expense.paidAmount, 0) : 0,
    createdAt: order.createdAt.toISOString(),
    items: order.items.map((item) => ({
      id: item.id,
      productId: item.productId,
      name: item.name,
      unit: item.unit,
      quantity: Number(item.quantity),
      unitCost: item.unitCost,
      suggestedPrice: item.suggestedPrice,
      priceGroup: item.priceGroup,
      lineTotal: item.lineTotal,
      salePrice: item.salePrice,
    })),
  };
}

const orderInclude = {
  expense: { select: { status: true, amount: true, paidAmount: true } },
  items: { orderBy: { name: "asc" as const } },
};

export async function listPurchaseOrders() {
  const orders = await prisma.purchaseOrder.findMany({
    orderBy: [{ receivedAt: { sort: "asc", nulls: "first" } }, { deliveryDate: "asc" }],
    take: 80,
    include: orderInclude,
  });
  return orders.map(toOrder);
}

export async function createPurchaseOrder(input: unknown) {
  const data = parse(createPurchaseOrderSchema, input);
  const ids = data.items.map((item) => item.productId);
  if (new Set(ids).size !== ids.length) throw new AppError("Produto repetido no pedido", 400);

  const products = await prisma.product.findMany({ where: { id: { in: ids }, isActive: true } });
  const byId = new Map(products.map((product) => [product.id, product]));

  const lines = data.items.map((item) => {
    const product = byId.get(item.productId);
    if (!product) throw new AppError("Produto não encontrado", 404);
    const unit = normalizeUnit(product.unit);
    if (DISCRETE_UNITS.has(unit) && !Number.isInteger(item.quantity)) {
      throw new AppError(`${product.name} pede quantidade inteira`, 400);
    }
    const quote = quoteLine({
      name: product.name,
      quantity: item.quantity,
      unitCost: item.unitCost,
      priceGroupId: product.priceGroup,
    });
    return {
      productId: product.id,
      name: product.name,
      unit,
      quantity: item.quantity,
      unitCost: item.unitCost,
      suggestedPrice: quote.suggestedPrice,
      priceGroup: quote.groupId,
      lineTotal: quote.lineTotal,
      salePrice: item.salePrice,
    };
  });

  const total = lines.reduce((sum, line) => sum + line.lineTotal, 0);
  if (total <= 0) throw new AppError("O pedido precisa de um valor", 400);

  const delivery = data.deliveryDate.split("-").reverse().join("/");
  const note = `Vendedor: ${data.sellerName}. Entrega: ${delivery}.`.slice(0, 200);

  const order = await prisma.$transaction(async (tx) => {
    const paidAt = data.paid ? new Date() : null;
    const expense = await tx.expense.create({
      data: {
        description: `Pedido ${data.supplierName}`.slice(0, 120),
        category: "FORNECEDOR",
        amount: total,
        dueDate: new Date(`${data.dueDate}T00:00:00.000Z`),
        status: data.paid ? ExpenseStatus.PAID : ExpenseStatus.PENDING,
        paidAmount: data.paid ? total : 0,
        method: data.paid ? PaymentMethod.OTHER : null,
        paidAt,
        note,
      },
    });
    if (paidAt) {
      await tx.expensePayment.create({
        data: { expenseId: expense.id, amount: total, method: PaymentMethod.OTHER, paidAt },
      });
    }

    return tx.purchaseOrder.create({
      data: {
        supplierName: data.supplierName,
        sellerName: data.sellerName,
        dueDate: new Date(`${data.dueDate}T00:00:00.000Z`),
        deliveryDate: new Date(`${data.deliveryDate}T00:00:00.000Z`),
        paid: data.paid,
        total,
        expenseId: expense.id,
        items: { create: lines },
      },
      include: orderInclude,
    });
  });

  return toOrder(order);
}

export async function receivePurchaseOrder(id: string, input: unknown) {
  const data = parse(receivePurchaseOrderSchema, input ?? {});
  const order = await prisma.purchaseOrder.findUnique({
    where: { id },
    include: { items: true, expense: true },
  });
  if (!order) throw new AppError("Pedido não encontrado", 404);
  if (order.receivedAt) throw new AppError("Pedido já recebido", 409);
  if (order.items.length === 0) throw new AppError("Pedido sem produtos", 400);

  const method = data.method ?? "DINHEIRO";
  const saved = await prisma.$transaction(async (tx) => {
    for (const item of order.items) {
      await tx.product.update({
        where: { id: item.productId },
        data: {
          stock: { increment: item.quantity },
          costPrice: item.unitCost,
          ...(item.salePrice > 0 ? { price: item.salePrice } : {}),
        },
      });
    }

    const settled = order.expenseId
      ? await settleExpenseBalance(tx, order.expenseId, method)
      : false;

    const updated = await tx.purchaseOrder.update({
      where: { id },
      data: { receivedAt: new Date() },
      include: orderInclude,
    });
    return { order: updated, settled };
  });
  invalidateCatalogStamp();

  return { ...toOrder(saved.order), settled: saved.settled };
}

export async function deletePurchaseOrder(id: string) {
  const order = await prisma.purchaseOrder.findUnique({
    where: { id },
    include: { expense: { include: { cashierSession: { select: { status: true } } } } },
  });
  if (!order) throw new AppError("Pedido não encontrado", 404);
  if (order.receivedAt) throw new AppError("Pedido já recebido. O estoque já foi atualizado.", 409);
  if (order.expense?.cashierSession?.status === "CLOSED") {
    throw new AppError("A conta deste pedido está ligada a um caixa já fechado", 409);
  }

  await prisma.$transaction(async (tx) => {
    const removed = await tx.purchaseOrder.deleteMany({ where: { id, receivedAt: null } });
    if (removed.count === 0) throw new AppError("Pedido já recebido. O estoque já foi atualizado.", 409);
    if (order.expenseId) await tx.expense.delete({ where: { id: order.expenseId } });
  });
}
