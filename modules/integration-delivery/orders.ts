import { prisma } from "@/lib/prisma";
import { AppError } from "@/modules/shared/errors";
import { parse } from "@/modules/shared/validation";
import {
  createAppOrderSchema,
  formatDeliveryAddress,
  mapSignaledPayment,
} from "./schema";
import { notifyDeliveryStatus } from "./webhook";

export async function createAppDeliveryOrder(input: unknown, idempotencyKey?: string | null) {
  const data = parse(createAppOrderSchema, input);
  const key = (idempotencyKey?.trim() || data.externalOrderId).trim();
  if (key && key !== data.externalOrderId) {
    // Prefer body externalOrderId as SoT; header should match when both present.
    throw new AppError("Idempotency-Key deve coincidir com externalOrderId", 400);
  }

  const existing = await prisma.deliveryOrder.findUnique({
    where: { externalOrderId: data.externalOrderId },
    select: { id: true, status: true, source: true },
  });
  if (existing) {
    return {
      id: existing.id,
      status: existing.status,
      source: existing.source,
    } as const;
  }

  const productIds = [...new Set(data.items.map((item) => item.externalProductId))];
  const products = await prisma.product.findMany({
    where: { id: { in: productIds }, isActive: true },
    select: { id: true, stock: true },
  });
  if (products.length !== productIds.length) {
    throw new AppError("Produto não encontrado ou inativo", 404);
  }

  for (const product of products) {
    const stock = Number(product.stock);
    const needed = data.items
      .filter((item) => item.externalProductId === product.id)
      .reduce((sum, item) => sum + item.quantity, 0);
    if (stock <= 0) {
      throw new AppError("Produto indisponível no estoque", 409);
    }
    if (needed > stock + 1e-9) {
      throw new AppError("Quantidade acima do estoque disponível", 409);
    }
  }

  const itemsSubtotal = data.items.reduce(
    (sum, item) => sum + Math.round(item.unitPriceCents * item.quantity),
    0,
  );
  const deliveryFee = Math.max(0, data.totalCents - itemsSubtotal);
  const noteParts = [
    data.notes?.trim() || null,
    data.pixPrepaid ? "PIX prepaid (APP)" : null,
  ].filter(Boolean);

  const order = await prisma.deliveryOrder.create({
    data: {
      source: "APP",
      status: "ABERTO",
      externalOrderId: data.externalOrderId,
      pixPrepaid: data.pixPrepaid,
      customerName: data.customerName,
      phone: data.customerPhone,
      address: formatDeliveryAddress(data.fulfillmentMode, data.address),
      note: noteParts.length ? noteParts.join(" · ") : null,
      deliveryFee,
      paymentMethod: mapSignaledPayment(data.paymentMethodSignaled),
      // No saleId — Sale only at Frente de Caixa → Pedidos on return.
      items: {
        create: data.items.map((item) => ({
          productId: item.externalProductId,
          name: item.name,
          quantity: item.quantity,
          price: item.unitPriceCents,
        })),
      },
    },
    select: { id: true, status: true, source: true, externalOrderId: true },
  });

  void notifyDeliveryStatus({
    externalOrderId: order.externalOrderId!,
    pdvDeliveryOrderId: order.id,
    status: order.status,
  });

  return {
    id: order.id,
    status: order.status,
    source: order.source,
  } as const;
}
