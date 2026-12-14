import { DeliveryStatus, PaymentMethod, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { paymentMethodLabel } from "@/modules/sales/payment-method";
import { AppError } from "@/modules/shared/errors";
import { parse } from "@/modules/shared/validation";
import { notifyDeliveryStatus } from "./notify";
import { createDeliverySchema, updateDeliverySchema } from "./schema";
import type { DeliveryOrderView } from "./types";

type OrderRow = {
  id: string;
  source: DeliveryOrderView["source"];
  status: DeliveryOrderView["status"];
  customerName: string;
  phone: string;
  address: string;
  note: string | null;
  deliveryFee: number;
  cashReceived: number | null;
  pixPrepaid: boolean;
  outForDelivery: boolean;
  paymentMethod: PaymentMethod;
  createdAt: Date;
  items: { productId: string; name: string; quantity: Prisma.Decimal | number; price: number }[];
};

function toOrder(order: OrderRow): DeliveryOrderView {
  const items = order.items.map((item) => ({
    productId: item.productId,
    name: item.name,
    quantity: Number(item.quantity),
    price: item.price,
  }));
  const deliveryFee = order.deliveryFee ?? 0;
  const total = items.reduce((sum, item) => sum + Math.round(item.price * item.quantity), 0) + deliveryFee;
  const cashReceived = order.paymentMethod === "MONEY" ? order.cashReceived : null;
  return {
    id: order.id,
    source: order.source,
    status: order.status,
    customerName: order.customerName,
    phone: order.phone,
    address: order.address,
    note: order.note ?? "",
    deliveryFee,
    cashReceived,
    pixPrepaid: order.pixPrepaid,
    outForDelivery: order.outForDelivery,
    change: cashReceived != null && cashReceived > 0 ? Math.max(0, cashReceived - total) : 0,
    paymentMethod: order.paymentMethod,
    paymentLabel: paymentMethodLabel(order.paymentMethod),
    total,
    createdAt: order.createdAt.toISOString(),
    items,
  };
}

export async function listDeliveryCustomers() {
  const rows = await prisma.$queryRaw<
    { customerName: string; phone: string; address: string }[]
  >`
    SELECT "customerName", phone, address
    FROM (
      SELECT DISTINCT ON (lower(btrim("customerName")), regexp_replace(phone, '\\D', '', 'g'))
        "customerName",
        phone,
        address,
        "createdAt"
      FROM "DeliveryOrder"
      WHERE btrim("customerName") <> ''
      ORDER BY lower(btrim("customerName")), regexp_replace(phone, '\\D', '', 'g'), "createdAt" DESC
    ) AS latest
    ORDER BY "createdAt" DESC
    LIMIT 200
  `;
  return rows.map((row) => ({
    name: row.customerName.trim(),
    phone: row.phone.trim(),
    address: row.address.trim(),
  }));
}

export async function listDeliveryOrders(status?: DeliveryStatus) {
  const orders = await prisma.deliveryOrder.findMany({
    where: status ? { status } : { status: { not: "CANCELADO" } },
    orderBy: { createdAt: "desc" },
    take: 80,
    include: { items: { orderBy: { name: "asc" } } },
  });
  return orders.map(toOrder);
}

export async function createDeliveryOrder(input: unknown) {
  const data = parse(createDeliverySchema, input);
  const quantities = new Map<string, number>();
  for (const item of data.items) {
    quantities.set(item.productId, (quantities.get(item.productId) ?? 0) + item.quantity);
  }
  const products = await prisma.product.findMany({
    where: { id: { in: [...quantities.keys()] }, isActive: true },
    select: { id: true, name: true, price: true },
  });
  if (products.length !== quantities.size) {
    throw new AppError("Produto não encontrado ou inativo", 404);
  }

  const productsTotal = products.reduce(
    (sum, product) => sum + Math.round(product.price * (quantities.get(product.id) ?? 0)),
    0,
  );
  const total = productsTotal + data.deliveryFee;
  const cashReceived =
    data.paymentMethod === "MONEY" && data.cashReceived != null && data.cashReceived > 0
      ? data.cashReceived
      : null;
  if (cashReceived != null && cashReceived < total) {
    throw new AppError("O valor recebido não cobre o pedido", 400);
  }

  const order = await prisma.deliveryOrder.create({
    data: {
      source: "BALCAO",
      status: "ABERTO",
      customerName: data.customerName,
      phone: data.phone,
      address: data.address,
      note: data.note || null,
      deliveryFee: data.deliveryFee,
      cashReceived,
      paymentMethod: data.paymentMethod,
      items: {
        create: products.map((product) => ({
          productId: product.id,
          name: product.name,
          quantity: quantities.get(product.id) ?? 0,
          price: product.price,
        })),
      },
    },
    include: { items: true },
  });
  return toOrder(order);
}

export async function updateDeliveryStatus(id: string, input: unknown) {
  const data = parse(updateDeliverySchema, input);
  const order = await prisma.deliveryOrder.findUnique({ where: { id }, include: { items: true } });
  if (!order) throw new AppError("Pedido não encontrado", 404);
  if (data.status === "SAIU") {
    if (order.status !== "ABERTO" && order.status !== "PAGO") {
      throw new AppError("Esse pedido não pode mais sair para entrega", 409);
    }
    if (order.outForDelivery) return toOrder({ ...order, items: order.items });
    const updated = await prisma.deliveryOrder.update({
      where: { id },
      data: { outForDelivery: true },
      include: { items: true },
    });
    await notifyDeliveryStatus({ ...updated, status: "OUT_FOR_DELIVERY" });
    return toOrder(updated);
  }
  if (data.status === "CANCELADO" && order.status !== "ABERTO") {
    throw new AppError("Só dá para cancelar um pedido que ainda não passou no caixa", 409);
  }
  if (data.status === "ENTREGUE" && order.status !== "PAGO") {
    throw new AppError("Passe o pedido no caixa antes de marcar a entrega", 409);
  }
  const updated = await prisma.deliveryOrder.update({
    where: { id },
    data: { status: data.status },
    include: { items: true },
  });
  await notifyDeliveryStatus(updated);
  return toOrder(updated);
}

export async function attachDeliveryToSale(
  tx: Prisma.TransactionClient,
  saleId: string,
  input: {
    deliveryOrderId?: string;
    delivery?: { customerName: string; phone: string; address: string; note?: string; deliveryFee?: number };
  },
  lines: { productId: string; name: string; quantity: number; priceAtSale: number }[],
  paymentMethod: PaymentMethod,
) {
  if (input.deliveryOrderId) {
    const order = await tx.deliveryOrder.findUnique({ where: { id: input.deliveryOrderId } });
    if (!order || order.status !== "ABERTO") {
      throw new AppError("Esse pedido de entrega não está aberto", 409);
    }
    await tx.deliveryOrder.update({
      where: { id: order.id },
      data: {
        status: order.pixPrepaid ? "PAGO" : "ENTREGUE",
        saleId,
        ...(input.delivery
          ? {
              customerName: input.delivery.customerName,
              phone: input.delivery.phone,
              address: input.delivery.address,
              note: input.delivery.note || null,
              deliveryFee: input.delivery.deliveryFee ?? order.deliveryFee,
            }
          : {}),
      },
    });
    return;
  }

  if (!input.delivery) return;
  await tx.deliveryOrder.create({
    data: {
      source: "BALCAO",
      status: "PAGO",
      customerName: input.delivery.customerName,
      phone: input.delivery.phone,
      address: input.delivery.address,
      note: input.delivery.note || null,
      deliveryFee: input.delivery.deliveryFee ?? 0,
      paymentMethod,
      saleId,
      items: {
        create: lines.map((line) => ({
          productId: line.productId,
          name: line.name,
          quantity: line.quantity,
          price: line.priceAtSale,
        })),
      },
    },
  });
}

export async function reopenDeliveryForSale(tx: Prisma.TransactionClient, saleId: string) {
  await tx.deliveryOrder.updateMany({
    where: { saleId, status: { in: ["PAGO", "ENTREGUE"] } },
    data: { status: "ABERTO", saleId: null },
  });
}
