import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { AppError } from "@/modules/shared/errors";
import { parse } from "@/modules/shared/validation";
import { calendarDay, type OfferInput } from "./pricing";
import { createPromotionSchema } from "./schema";

type Db = Prisma.TransactionClient | typeof prisma;

function dayStamp(value: Date) {
  const year = value.getUTCFullYear();
  const month = String(value.getUTCMonth() + 1).padStart(2, "0");
  const day = String(value.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function asDate(iso: string) {
  return new Date(`${iso}T00:00:00.000Z`);
}

function toOffer(row: {
  id: string;
  kind: OfferInput["kind"];
  mode: OfferInput["mode"];
  amount: number;
  minQuantity: Prisma.Decimal | null;
  items: { productId: string }[];
}): OfferInput {
  return {
    id: row.id,
    kind: row.kind,
    mode: row.mode,
    amount: row.amount,
    minQuantity: row.minQuantity == null ? null : Number(row.minQuantity),
    productIds: row.items.map((item) => item.productId),
  };
}

export async function activeOffers(db: Db = prisma, day = calendarDay()) {
  const rows = await db.promotion.findMany({
    where: { startsOn: { lte: day }, endsOn: { gte: day } },
    include: { items: { select: { productId: true } } },
  });
  return rows.map(toOffer);
}

export async function listPromotions() {
  const rows = await prisma.promotion.findMany({
    orderBy: [{ endsOn: "desc" }, { name: "asc" }],
    include: {
      items: {
        include: {
          product: { select: { id: true, name: true, price: true, costPrice: true, unit: true } },
        },
      },
    },
  });

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    kind: row.kind,
    mode: row.mode,
    amount: row.amount,
    minQuantity: row.minQuantity == null ? null : Number(row.minQuantity),
    startsOn: dayStamp(row.startsOn),
    endsOn: dayStamp(row.endsOn),
    items: row.items.map((item) => ({
      productId: item.product.id,
      name: item.product.name,
      unit: item.product.unit,
      price: item.product.price,
      costPrice: Math.round(Number(item.product.costPrice) || 0),
    })),
  }));
}

export async function createPromotion(input: unknown) {
  const data = parse(createPromotionSchema, input);
  const products = await prisma.product.findMany({
    where: { id: { in: data.productIds }, isActive: true },
    select: { id: true },
  });
  if (products.length !== data.productIds.length) {
    throw new AppError("Algum produto não está ativo", 400);
  }

  const created = await prisma.promotion.create({
    data: {
      name: data.name,
      kind: data.kind,
      mode: data.mode,
      amount: data.amount,
      minQuantity: data.kind === "CAMPANHA" ? data.minQuantity : null,
      startsOn: asDate(data.startsOn),
      endsOn: asDate(data.endsOn),
      items: {
        create: data.productIds.map((productId) => ({ productId })),
      },
    },
    select: { id: true },
  });

  const rows = await listPromotions();
  const promotion = rows.find((row) => row.id === created.id);
  if (!promotion) throw new AppError("Promoção não encontrada", 404);
  return promotion;
}

export async function deletePromotion(id: string) {
  const existing = await prisma.promotion.findUnique({ where: { id }, select: { id: true } });
  if (!existing) throw new AppError("Promoção não encontrada", 404);
  await prisma.promotion.delete({ where: { id } });
}
