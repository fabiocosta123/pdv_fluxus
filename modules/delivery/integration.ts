import { PaymentMethod, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { classifyProduct, priceGroup } from "@/modules/catalog/margin";
import { createPixCharge, getPixStatus } from "@/modules/pix/service";
import { quoteSale } from "@/modules/promotions/pricing";
import { activeOffers } from "@/modules/promotions/service";
import { AppError } from "@/modules/shared/errors";
import { parse } from "@/modules/shared/validation";
import { z } from "zod";

const addressSchema = z.object({
  street: z.string().trim().min(1).max(120),
  number: z.string().trim().min(1).max(20),
  complement: z.string().trim().max(80).optional().nullable(),
  district: z.string().trim().min(1).max(80),
  city: z.string().trim().min(1).max(80),
  state: z.string().trim().min(2).max(20),
  zip: z.string().trim().min(5).max(12),
});

const appOrderSchema = z.object({
  source: z.literal("APP"),
  externalOrderId: z.string().trim().min(1).max(80),
  customerName: z.string().trim().min(2).max(80),
  customerPhone: z.string().trim().min(8).max(20),
  paymentMethodSignaled: z.enum(["PIX", "CASH", "DEBIT", "CREDIT"]),
  fulfillmentMode: z.enum(["DELIVERY", "PICKUP"]),
  address: addressSchema.nullable(),
  notes: z.string().trim().max(180).nullable().optional(),
  totalCents: z.number().int().nonnegative().max(100_000_00),
  deliveryFeeCents: z.number().int().nonnegative().max(100_000_00).optional(),
  items: z
    .array(
      z.object({
        externalProductId: z.string().min(1),
        name: z.string().trim().min(1).max(120),
        unitPriceCents: z.number().int().nonnegative(),
        quantity: z.number().positive(),
        notes: z.string().trim().max(80).nullable().optional(),
      }),
    )
    .min(1),
  pixPrepaid: z.boolean(),
});

const pixChargeSchema = z.object({
  externalOrderId: z.string().trim().min(1).max(80),
  amountCents: z.number().int().min(35, "O PIX precisa ser de pelo menos R$ 0,35"),
  customerName: z.string().trim().min(2).max(80),
  customerPhone: z.string().trim().max(20).optional().default(""),
});

const PAYMENT: Record<"PIX" | "CASH" | "DEBIT" | "CREDIT", PaymentMethod> = {
  PIX: "PIX",
  CASH: "MONEY",
  DEBIT: "DEBIT",
  CREDIT: "CREDIT",
};

function formatAddress(
  address: z.infer<typeof addressSchema> | null,
  mode: "DELIVERY" | "PICKUP",
) {
  if (!address) return mode === "PICKUP" ? "Retirada no balcão" : "Endereço não informado";
  const line = [address.street, address.number, address.complement].filter(Boolean).join(", ");
  const place = [address.district, `${address.city}/${address.state}`, address.zip].filter(Boolean).join(" - ");
  return [line, place].filter(Boolean).join(" — ").slice(0, 180);
}

function chargeExpiry(value: string | null) {
  if (value) {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return new Date(Date.now() + 30 * 60 * 1000);
}

export async function listAppCatalog() {
  const products = await prisma.product.findMany({
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      price: true,
      stock: true,
      unit: true,
      priceGroup: true,
      imageUrl: true,
      isActive: true,
    },
  });
  const offers = await activeOffers();
  const quote = quoteSale({
    lines: products.map((product) => ({
      productId: product.id,
      name: product.name,
      shelfPrice: product.price,
      quantity: 1,
    })),
    offers,
  });
  const priced = new Map(quote.lines.map((line) => [line.productId, line]));

  return {
    products: products.map((product) => {
      const line = priced.get(product.id);
      const effective = line?.priceAtSale ?? product.price;
      const group = priceGroup(product.priceGroup ?? classifyProduct(product.name));
      const stock = Number(product.stock);
      return {
        externalId: product.id,
        name: product.name,
        description: null,
        category: group.label,
        imageUrl: product.imageUrl,
        listPriceCents: product.price,
        effectivePriceCents: effective,
        stock: product.isActive && Number.isFinite(stock) ? stock : 0,
        unitLabel: product.unit || "UN",
        offerLabel: line && line.discount > 0 ? "Oferta" : null,
        offerId: null,
        active: product.isActive,
      };
    }),
  };
}

export async function receiveAppOrder(input: unknown) {
  const data = parse(appOrderSchema, input);
  if (data.pixPrepaid && data.paymentMethodSignaled !== "PIX") {
    throw new AppError("Só o Pix pago online entra direto no caixa", 400);
  }

  const existing = await prisma.deliveryOrder.findUnique({
    where: { externalOrderId: data.externalOrderId },
    select: { id: true },
  });
  if (existing) return { id: existing.id };

  const grouped = new Map<string, { name: string; quantity: number; price: number }>();
  for (const item of data.items) {
    const current = grouped.get(item.externalProductId);
    if (current && current.price !== item.unitPriceCents) {
      throw new AppError("O mesmo produto chegou com preços diferentes", 400);
    }
    grouped.set(item.externalProductId, {
      name: item.name,
      quantity: (current?.quantity ?? 0) + item.quantity,
      price: item.unitPriceCents,
    });
  }

  const products = await prisma.product.findMany({
    where: { id: { in: [...grouped.keys()] }, isActive: true },
    select: { id: true, name: true },
  });
  if (products.length !== grouped.size) {
    throw new AppError("Produto não encontrado ou inativo", 404);
  }
  const names = new Map(products.map((product) => [product.id, product.name]));

  const linesTotal = [...grouped.values()].reduce(
    (sum, item) => sum + Math.round(item.price * item.quantity),
    0,
  );
  const deliveryFee = data.deliveryFeeCents ?? Math.max(0, data.totalCents - linesTotal);
  const itemNotes = data.items.map((item) => item.notes?.trim()).filter(Boolean);
  const note = [data.notes?.trim(), ...itemNotes].filter(Boolean).join(" · ").slice(0, 180);

  try {
    const order = await prisma.deliveryOrder.create({
      data: {
        source: "APP",
        status: "ABERTO",
        customerName: data.customerName,
        phone: data.customerPhone,
        address: formatAddress(data.address, data.fulfillmentMode),
        note: note || null,
        deliveryFee,
        paymentMethod: PAYMENT[data.paymentMethodSignaled],
        externalOrderId: data.externalOrderId,
        pixPrepaid: data.pixPrepaid,
        items: {
          create: [...grouped.entries()].map(([productId, item]) => ({
            productId,
            name: item.name || names.get(productId) || "Produto",
            quantity: item.quantity,
            price: item.price,
          })),
        },
      },
      select: { id: true },
    });
    return { id: order.id };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const again = await prisma.deliveryOrder.findUnique({
        where: { externalOrderId: data.externalOrderId },
        select: { id: true },
      });
      if (again) return { id: again.id };
    }
    throw error;
  }
}

export async function createAppPixCharge(input: unknown) {
  const data = parse(pixChargeSchema, input);
  const existing = await prisma.deliveryPixCharge.findUnique({
    where: { externalOrderId: data.externalOrderId },
  });
  if (existing) {
    return {
      copyPaste: existing.copyPaste,
      qrPayload: existing.qrPayload,
      expiresAt: (existing.expiresAt ?? chargeExpiry(null)).toISOString(),
      providerRef: existing.chargeId,
    };
  }

  const charge = await createPixCharge({
    amount: data.amountCents,
    customerName: data.customerName,
  });
  const expiresAt = chargeExpiry(charge.expiresAt);
  try {
    const saved = await prisma.deliveryPixCharge.create({
      data: {
        externalOrderId: data.externalOrderId,
        chargeId: charge.id,
        amount: data.amountCents,
        copyPaste: charge.payload,
        qrPayload: charge.payload,
        expiresAt,
      },
    });
    return {
      copyPaste: saved.copyPaste,
      qrPayload: saved.qrPayload,
      expiresAt: expiresAt.toISOString(),
      providerRef: saved.chargeId,
    };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const again = await prisma.deliveryPixCharge.findUnique({
        where: { externalOrderId: data.externalOrderId },
      });
      if (again) {
        return {
          copyPaste: again.copyPaste,
          qrPayload: again.qrPayload,
          expiresAt: (again.expiresAt ?? expiresAt).toISOString(),
          providerRef: again.chargeId,
        };
      }
    }
    throw error;
  }
}

export function customerStatusFromStore(order: { status: string; outForDelivery: boolean }) {
  if (order.status === "CANCELADO") return "CANCELED" as const;
  if (order.status === "ENTREGUE") return "DELIVERED" as const;
  if (order.outForDelivery) return "OUT_FOR_DELIVERY" as const;
  if (order.status === "PAGO") return "PAID" as const;
  return "PLACED" as const;
}

export async function appOrderFulfillment(externalOrderId: string) {
  const order = await prisma.deliveryOrder.findUnique({
    where: { externalOrderId },
    select: { id: true, status: true, outForDelivery: true, externalOrderId: true },
  });
  if (!order?.externalOrderId) throw new AppError("Pedido não encontrado", 404);
  return {
    externalOrderId: order.externalOrderId,
    pdvDeliveryOrderId: order.id,
    status: order.status,
    outForDelivery: order.outForDelivery,
    customerStatus: customerStatusFromStore(order),
  };
}

export async function appPixChargeStatus(externalOrderId: string) {
  const charge = await prisma.deliveryPixCharge.findUnique({
    where: { externalOrderId },
  });
  if (!charge) throw new AppError("Cobrança PIX não encontrada", 404);
  const status = await getPixStatus(charge.chargeId);
  return { paid: status.paid, status: status.paid ? "paid" : "pending" };
}
