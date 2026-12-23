import { LedgerEntryType, PaymentMethod, SaleStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { chargeCustomerWallet } from "@/modules/customers/service";
import { notifyDeliveryStatus } from "@/modules/delivery/notify";
import { attachDeliveryToSale, reopenDeliveryForSale } from "@/modules/delivery/service";
import { catalogStamp, invalidateCatalogStamp } from "@/modules/catalog/service";
import { calendarDay, customerBenefit, quoteSale } from "@/modules/promotions/pricing";
import { activeOffers } from "@/modules/promotions/service";
import { AppError } from "@/modules/shared/errors";
import { parse } from "@/modules/shared/validation";
import { mapPaymentMethod, paymentMethodLabel } from "./payment-method";
import { createSaleSchema, saleHistorySchema, updateSaleSchema } from "./schema";

async function freshCatalog(productIds: string[]) {
  const ids = [...new Set(productIds)];
  const products = ids.length
    ? await prisma.product.findMany({
        where: { id: { in: ids } },
        select: { id: true, stock: true },
      })
    : [];
  return {
    catalogStamp: await catalogStamp(true),
    stocks: products.map((product) => ({
      id: product.id,
      stock: product.stock.toString(),
    })),
  };
}

function settlePayments(
  payments: { method: PaymentMethod; value: number }[],
  total: number,
) {
  const rounded = payments
    .map((payment) => ({ ...payment, value: Math.round(payment.value) }))
    .filter((payment) => payment.value > 0);

  let walletTotal = rounded
    .filter((payment) => payment.method === "WALLET")
    .reduce((sum, payment) => sum + payment.value, 0);

  if (walletTotal > total) {
    let excess = walletTotal - total;
    for (let index = rounded.length - 1; index >= 0 && excess > 0; index -= 1) {
      const payment = rounded[index];
      if (payment.method !== "WALLET") continue;
      const cut = Math.min(payment.value, excess);
      payment.value -= cut;
      excess -= cut;
    }
    walletTotal = total;
  }

  const settled = rounded.filter((payment) => payment.value > 0);
  const totalPaid = settled.reduce((sum, payment) => sum + payment.value, 0);
  return { payments: settled, totalPaid, walletTotal, change: totalPaid - total };
}

export async function createSale(input: unknown) {
  const data = parse(createSaleSchema, input);

  const quantities = new Map<string, number>();
  for (const item of data.cart) {
    quantities.set(item.id, (quantities.get(item.id) ?? 0) + item.quantity);
  }

  const previousStamp = await catalogStamp(true);
  const sale = await prisma.$transaction(async (tx) => {
    const drafts: {
      productId: string;
      name: string;
      shelfPrice: number;
      quantity: number;
    }[] = [];

    const pendingDelivery = data.deliveryOrderId
      ? await tx.deliveryOrder.findUnique({
          where: { id: data.deliveryOrderId },
          include: { items: { select: { productId: true, price: true } } },
        })
      : null;
    if (data.deliveryOrderId && (!pendingDelivery || pendingDelivery.status !== "ABERTO")) {
      throw new AppError("Esse pedido de entrega não está aberto", 409);
    }
    const appPrices =
      pendingDelivery?.source === "APP"
        ? new Map(pendingDelivery.items.map((item) => [item.productId, item.price]))
        : null;

    for (const [productId, quantity] of quantities) {
      const product = await tx.product.findUnique({
        where: { id: productId },
        select: { id: true, name: true, price: true, isActive: true },
      });

      if (!product || !product.isActive) {
        throw new AppError("Produto não encontrado ou inativo", 404);
      }

      const updated = await tx.product.updateMany({
        where: {
          id: productId,
          isActive: true,
        },
        data: {
          stock: { decrement: quantity },
        },
      });

      if (updated.count !== 1) {
        throw new AppError("Produto não encontrado ou inativo", 404);
      }

      drafts.push({
        productId: product.id,
        name: product.name,
        shelfPrice: appPrices?.get(product.id) ?? product.price,
        quantity,
      });
    }

    const session = await tx.cashierSession.findFirst({
      where: { status: "OPEN" },
      select: { id: true },
    });
    if (!session) {
      throw new AppError("Caixa fechado. Abra o caixa antes de vender.", 409);
    }

    let customerName: string | null = null;
    if (data.customerId) {
      const customer = await tx.customer.findUnique({
        where: { id: data.customerId },
        select: { id: true, name: true },
      });
      if (!customer) throw new AppError("Cliente não encontrado", 404);
      customerName = customer.name;
    }

    const offers = appPrices ? [] : await activeOffers(tx, calendarDay());
    const pricedName = appPrices ? null : customerName;
    const internal = customerBenefit(pricedName) === "INTERNO";
    const quote = quoteSale({ lines: drafts, offers, customerName: pricedName });
    const lines = quote.lines;
    let deliveryFee = data.delivery?.deliveryFee ?? 0;
    if (pendingDelivery && !data.delivery) {
      deliveryFee = pendingDelivery.deliveryFee;
    }
    const total = internal ? 0 : quote.total + deliveryFee;

    const settled =
      total === 0
        ? { payments: [], totalPaid: 0, walletTotal: 0, change: 0 }
        : settlePayments(
            data.payments.map((payment) => ({
              method: mapPaymentMethod(payment.method),
              value: payment.value,
            })),
            total,
          );
    if (total > 0 && data.payments.length === 0) {
      throw new AppError("Nenhum pagamento informado", 400);
    }
    if (settled.totalPaid < total) {
      throw new AppError("Pagamento insuficiente", 400);
    }

    const { payments, walletTotal, change } = settled;
    const totalPaidSettled = settled.totalPaid;
    if (change > totalPaidSettled - walletTotal) {
      throw new AppError("Carteira não gera troco", 400);
    }
    if (walletTotal > 0 && !data.customerId) {
      throw new AppError("Selecione um cliente para vender em carteira", 400);
    }

    const sale = await tx.sale.create({
      data: {
        total,
        discount: quote.discount,
        totalPaid: totalPaidSettled,
        change,
        status: SaleStatus.COMPLETED,
        customerId: data.customerId ?? null,
        cashierSessionId: session.id,
        items: { create: lines },
        payments: {
          create: payments.map((payment) => ({
            method: payment.method,
            amount: payment.value,
            value: payment.value,
          })),
        },
      },
    });

    if (walletTotal > 0 && data.customerId && !internal) {
      await chargeCustomerWallet(tx, {
        customerId: data.customerId,
        amount: walletTotal,
        saleId: sale.id,
        cashierSessionId: session.id,
      });
    }

    await attachDeliveryToSale(
      tx,
      sale.id,
      { deliveryOrderId: data.deliveryOrderId, delivery: data.delivery },
      lines,
      payments[0]?.method ?? "MONEY",
    );

    invalidateCatalogStamp();
    return {
      id: sale.id,
      total,
      discount: quote.discount,
      change,
      items: lines,
    };
  });
  if (data.deliveryOrderId) {
    const linked = await prisma.deliveryOrder.findUnique({
      where: { id: data.deliveryOrderId },
      select: { id: true, externalOrderId: true, status: true },
    });
    // Prepaid PIX leaves the APP card at PAGO (not ENTREGUE). Notify Delivery
    // so tracking can show Pago without waiting for the throttled PDV pull.
    if (linked?.status === "ENTREGUE" || linked?.status === "PAGO") {
      await notifyDeliveryStatus(linked);
    }
  }
  return {
    ...sale,
    previousStamp,
    ...(await freshCatalog(sale.items.map((item) => item.productId))),
  };
}

export async function listOpenSales() {
  const session = await prisma.cashierSession.findFirst({
    where: { status: "OPEN" },
    select: { id: true },
  });
  if (!session) return [];

  const sales = await prisma.sale.findMany({
    where: { cashierSessionId: session.id, status: SaleStatus.COMPLETED },
    orderBy: { createdAt: "desc" },
    take: 30,
    include: {
      items: { select: { name: true, quantity: true, subtotal: true } },
      payments: { select: { method: true, value: true } },
      customer: { select: { name: true } },
    },
  });

  return sales.map((sale) => ({
    id: sale.id,
    total: sale.total,
    createdAt: sale.createdAt,
    customerName: sale.customer?.name ?? null,
    items: sale.items.map((item) => ({
      name: item.name,
      quantity: Number(item.quantity),
      subtotal: item.subtotal,
    })),
    payments: sale.payments.map((payment) => ({
      method: paymentMethodLabel(payment.method),
      value: payment.value,
    })),
  }));
}

export async function cancelSale(id: string) {
  const previousStamp = await catalogStamp(true);
  const canceled = await prisma.$transaction(async (tx) => {
    const sale = await tx.sale.findUnique({
      where: { id },
      include: {
        items: true,
        payments: true,
        cashierSession: { select: { id: true, status: true } },
      },
    });

    if (!sale || sale.status !== SaleStatus.COMPLETED) {
      throw new AppError("Venda não encontrada", 404);
    }
    const session = sale.cashierSession;
    if (!session || session.status !== "OPEN") {
      throw new AppError("Só é possível estornar venda do caixa aberto", 409);
    }

    const canceled = await tx.sale.updateMany({
      where: { id: sale.id, status: SaleStatus.COMPLETED },
      data: { status: SaleStatus.CANCELED },
    });
    if (canceled.count !== 1) {
      throw new AppError("Essa venda já foi estornada", 409);
    }

    for (const item of sale.items) {
      await tx.product.update({
        where: { id: item.productId },
        data: { stock: { increment: item.quantity } },
      });
    }
    const reopened = await tx.deliveryOrder.findFirst({
      where: { saleId: sale.id },
      select: { id: true, externalOrderId: true },
    });
    await reopenDeliveryForSale(tx, sale.id);
    invalidateCatalogStamp();

    const walletTotal = sale.payments
      .filter((payment) => payment.method === PaymentMethod.WALLET)
      .reduce((sum, payment) => sum + payment.value, 0);

    if (walletTotal > 0 && sale.customerId) {
      const customer = await tx.customer.findUnique({ where: { id: sale.customerId } });
      if (!customer || customer.currentDebt < walletTotal) {
        throw new AppError("O fiado dessa venda já foi recebido", 409);
      }

      const updated = await tx.customer.updateMany({
        where: { id: customer.id, currentDebt: { gte: walletTotal } },
        data: { currentDebt: { decrement: walletTotal } },
      });
      if (updated.count !== 1) {
        throw new AppError("Não foi possível estornar o fiado", 409);
      }

      await tx.customerLedgerEntry.create({
        data: {
          customerId: customer.id,
          type: LedgerEntryType.PAYMENT,
          amount: walletTotal,
          balanceAfter: customer.currentDebt - walletTotal,
          method: PaymentMethod.WALLET,
          note: "Estorno da venda",
          cashierSessionId: session.id,
        },
      });
    }

    return {
      id: sale.id,
      status: SaleStatus.CANCELED,
      productIds: sale.items.map((item) => item.productId),
      reopened,
    };
  });
  if (canceled.reopened?.externalOrderId) {
    await notifyDeliveryStatus({
      id: canceled.reopened.id,
      externalOrderId: canceled.reopened.externalOrderId,
      status: "ABERTO",
    });
  }
  return {
    id: canceled.id,
    status: canceled.status,
    previousStamp,
    ...(await freshCatalog(canceled.productIds)),
  };
}

const STORE_TIMEZONE = "America/Sao_Paulo";

function storeToday() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: STORE_TIMEZONE }).format(new Date());
}

function historyBounds(from: string, to: string, fromTime: string, toTime: string) {
  return {
    start: new Date(`${from}T${fromTime}:00.000-03:00`),
    end: new Date(`${to}T${toTime}:59.999-03:00`),
  };
}

function saleEditable(status: SaleStatus, cashierStatus: "OPEN" | "CLOSED" | null) {
  return status === SaleStatus.COMPLETED && cashierStatus === "OPEN";
}

function shiftDay(iso: string, days: number) {
  const [year, month, day] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  const nextYear = date.getUTCFullYear();
  const nextMonth = String(date.getUTCMonth() + 1).padStart(2, "0");
  const nextDay = String(date.getUTCDate()).padStart(2, "0");
  return `${nextYear}-${nextMonth}-${nextDay}`;
}

type Champion = {
  name: string;
  quantity: number;
  margin: number;
  profit: number;
};

function saleMargin(revenue: number, cost: number) {
  const profit = revenue - cost;
  const margin = revenue > 0 ? Math.round((profit / revenue) * 1000) / 10 : 0;
  return { profit, margin };
}

function productNeedle(term: string) {
  return term.trim().toLocaleLowerCase("pt-BR");
}

function itemMatchesProduct(
  item: { name: string; product: { name: string; barCode: string | null } },
  needle: string,
) {
  return (
    item.name.toLocaleLowerCase("pt-BR").includes(needle) ||
    item.product.name.toLocaleLowerCase("pt-BR").includes(needle) ||
    (item.product.barCode ?? "").toLocaleLowerCase("pt-BR").includes(needle)
  );
}

async function championBetween(from: string, to: string): Promise<Champion | null> {
  const { start, end } = historyBounds(from, to, "00:00", "23:59");
  const items = await prisma.saleItem.findMany({
    where: { sale: { status: SaleStatus.COMPLETED, createdAt: { gte: start, lte: end } } },
    select: {
      productId: true,
      name: true,
      quantity: true,
      subtotal: true,
      product: { select: { name: true, costPrice: true } },
    },
  });

  const grouped = new Map<string, { name: string; quantity: number; revenue: number; cost: number }>();
  for (const item of items) {
    const quantity = Number(item.quantity);
    const current = grouped.get(item.productId) ?? {
      name: item.product.name || item.name,
      quantity: 0,
      revenue: 0,
      cost: 0,
    };
    current.quantity += quantity;
    current.revenue += item.subtotal;
    current.cost += Math.round(Number(item.product.costPrice) * quantity);
    grouped.set(item.productId, current);
  }

  let best: Champion | null = null;
  for (const row of grouped.values()) {
    const { profit, margin } = saleMargin(row.revenue, row.cost);
    if (
      !best ||
      row.quantity > best.quantity ||
      (row.quantity === best.quantity && profit > best.profit)
    ) {
      best = { name: row.name, quantity: row.quantity, margin, profit };
    }
  }
  return best;
}

async function totalBetween(from: string, to: string) {
  const { start, end } = historyBounds(from, to, "00:00", "23:59");
  const result = await prisma.sale.aggregate({
    where: { status: SaleStatus.COMPLETED, createdAt: { gte: start, lte: end } },
    _sum: { total: true },
  });
  return result._sum.total ?? 0;
}

export async function listChampions() {
  const today = storeToday();
  const weekStart = shiftDay(today, -((new Date(`${today}T12:00:00.000Z`).getUTCDay() + 6) % 7));
  const monthStart = `${today.slice(0, 8)}01`;
  const [day, week, month, dayTotal, weekTotal, monthTotal] = await Promise.all([
    championBetween(today, today),
    championBetween(weekStart, today),
    championBetween(monthStart, today),
    totalBetween(today, today),
    totalBetween(weekStart, today),
    totalBetween(monthStart, today),
  ]);
  return {
    day,
    week,
    month,
    totals: { day: dayTotal, week: weekTotal, month: monthTotal },
  };
}

export async function listSales(input: {
  from?: string | null;
  to?: string | null;
  fromTime?: string | null;
  toTime?: string | null;
  product?: string | null;
}) {
  const today = storeToday();
  const data = parse(saleHistorySchema, {
    from: input.from || today,
    to: input.to || today,
    fromTime: input.fromTime || "00:00",
    toTime: input.toTime || "23:59",
    product: input.product ?? "",
  });
  if (data.from > data.to || (data.from === data.to && data.fromTime > data.toTime)) {
    throw new AppError("O início do período é maior que o fim", 400);
  }

  const { start, end } = historyBounds(data.from, data.to, data.fromTime, data.toTime);
  const sales = await prisma.sale.findMany({
    where: { createdAt: { gte: start, lte: end } },
    orderBy: { createdAt: "desc" },
    include: {
      items: {
        select: {
          name: true,
          quantity: true,
          priceAtSale: true,
          subtotal: true,
          productId: true,
          product: { select: { name: true, barCode: true, costPrice: true } },
        },
        orderBy: { id: "asc" },
      },
      payments: { select: { method: true, value: true } },
      customer: { select: { name: true } },
      cashierSession: { select: { status: true } },
    },
  });

  const needle = productNeedle(data.product);
  const visible = needle
    ? sales.filter((sale) => sale.items.some((item) => itemMatchesProduct(item, needle)))
    : sales;

  const grouped = new Map<
    string,
    { id: string; name: string; quantity: number; revenue: number; cost: number }
  >();
  if (needle) {
    for (const sale of visible) {
      if (sale.status !== SaleStatus.COMPLETED) continue;
      for (const item of sale.items) {
        if (!itemMatchesProduct(item, needle)) continue;
        const quantity = Number(item.quantity);
        const current = grouped.get(item.productId) ?? {
          id: item.productId,
          name: item.product.name || item.name,
          quantity: 0,
          revenue: 0,
          cost: 0,
        };
        current.quantity += quantity;
        current.revenue += item.subtotal;
        current.cost += Math.round(Number(item.product.costPrice) * quantity);
        grouped.set(item.productId, current);
      }
    }
  }

  const products = [...grouped.values()]
    .map((row) => {
      const { profit, margin } = saleMargin(row.revenue, row.cost);
      return {
        id: row.id,
        name: row.name,
        quantity: row.quantity,
        revenue: row.revenue,
        margin,
        profit,
      };
    })
    .sort(
      (a, b) => b.quantity - a.quantity || b.profit - a.profit || a.name.localeCompare(b.name, "pt-BR"),
    );

  return {
    from: data.from,
    to: data.to,
    fromTime: data.fromTime,
    toTime: data.toTime,
    product: data.product,
    products,
    sales: visible.map((sale) => ({
      id: sale.id,
      status: sale.status,
      total: sale.total,
      createdAt: sale.createdAt.toISOString(),
      customerName: sale.customer?.name ?? null,
      editable: saleEditable(sale.status, sale.cashierSession?.status ?? null),
      items: sale.items.map((item) => ({
        name: item.name,
        quantity: Number(item.quantity),
        priceAtSale: item.priceAtSale,
        subtotal: item.subtotal,
      })),
      payments: sale.payments.map((payment) => ({
        method: paymentMethodLabel(payment.method),
        value: payment.value,
      })),
    })),
  };
}

export async function getSale(id: string) {
  const sale = await prisma.sale.findUnique({
    where: { id },
    include: {
      items: true,
      payments: true,
      customer: { select: { name: true, document: true } },
      cashierSession: { select: { status: true } },
    },
  });
  if (!sale) throw new AppError("Venda não encontrada", 404);

  return {
    id: sale.id,
    status: sale.status,
    total: sale.total,
    discount: sale.discount,
    totalPaid: sale.totalPaid,
    change: sale.change,
    createdAt: sale.createdAt.toISOString(),
    editable: saleEditable(sale.status, sale.cashierSession?.status ?? null),
    customer: sale.customer
      ? { name: sale.customer.name, document: sale.customer.document ?? "" }
      : null,
    items: sale.items.map((item) => ({
      productId: item.productId,
      name: item.name,
      quantity: Number(item.quantity),
      priceAtSale: item.priceAtSale,
      subtotal: item.subtotal,
      discount: item.discount,
    })),
    payments: sale.payments.map((payment) => ({
      method: paymentMethodLabel(payment.method),
      value: payment.value,
    })),
  };
}

export async function updateSale(id: string, input: unknown) {
  const data = parse(updateSaleSchema, input);
  const requested = new Map<string, number>();
  for (const item of data.items) {
    requested.set(item.productId, (requested.get(item.productId) ?? 0) + item.quantity);
  }

  const previousStamp = await catalogStamp(true);
  const changedIds = await prisma.$transaction(async (tx) => {
    const sale = await tx.sale.findUnique({
      where: { id },
      include: {
        items: true,
        payments: true,
        customer: { select: { name: true } },
        cashierSession: { select: { status: true } },
      },
    });
    if (!sale || sale.status !== SaleStatus.COMPLETED) {
      throw new AppError("Venda não encontrada", 404);
    }
    if (sale.cashierSession?.status !== "OPEN") {
      throw new AppError("Só é possível editar venda do caixa aberto", 409);
    }

    const previousQty = new Map<string, number>();
    const previousList = new Map<string, number>();
    for (const item of sale.items) {
      previousQty.set(item.productId, (previousQty.get(item.productId) ?? 0) + Number(item.quantity));
      if (!previousList.has(item.productId)) {
        previousList.set(item.productId, item.listPrice > 0 ? item.listPrice : item.priceAtSale);
      }
    }

    const drafts: {
      productId: string;
      name: string;
      shelfPrice: number;
      quantity: number;
    }[] = [];

    for (const [productId, quantity] of requested) {
      const product = await tx.product.findUnique({
        where: { id: productId },
        select: { id: true, name: true, price: true, isActive: true },
      });
      if (!product) throw new AppError("Produto não encontrado", 404);
      const previous = previousQty.get(productId) ?? 0;
      if (quantity > previous && !product.isActive) {
        throw new AppError("Produto não encontrado ou inativo", 404);
      }
      drafts.push({
        productId,
        name: product.name,
        shelfPrice: previousList.get(productId) ?? product.price,
        quantity,
      });
    }

    const offers = await activeOffers(tx, calendarDay());
    const quote = quoteSale({ lines: drafts, offers, customerName: sale.customer?.name });
    const lines = quote.lines;
    const total = quote.total;
    if (total > sale.totalPaid) {
      throw new AppError("O novo total passa do valor já pago. Estorne e faça outra venda.", 400);
    }
    const change = sale.totalPaid - total;
    const walletTotal = sale.payments
      .filter((payment) => payment.method === PaymentMethod.WALLET)
      .reduce((sum, payment) => sum + payment.value, 0);
    if (change > sale.totalPaid - walletTotal) {
      throw new AppError("Carteira não gera troco", 400);
    }

    const productIds = new Set([...previousQty.keys(), ...requested.keys()]);
    for (const productId of productIds) {
      const delta = (previousQty.get(productId) ?? 0) - (requested.get(productId) ?? 0);
      if (delta === 0) continue;
      await tx.product.update({
        where: { id: productId },
        data: { stock: { increment: delta } },
      });
    }

    await tx.saleItem.deleteMany({ where: { saleId: sale.id } });
    await tx.saleItem.createMany({
      data: lines.map((line) => ({ ...line, saleId: sale.id })),
    });
    const saved = await tx.sale.updateMany({
      where: { id: sale.id, status: SaleStatus.COMPLETED },
      data: { total, discount: quote.discount, change },
    });
    if (saved.count !== 1) throw new AppError("Essa venda já foi estornada", 409);
    invalidateCatalogStamp();
    return [...productIds];
  });

  return { ...(await getSale(id)), previousStamp, ...(await freshCatalog(changedIds)) };
}
