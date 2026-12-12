import { prisma } from "@/lib/prisma";
import { AppError } from "@/modules/shared/errors";
import { parse } from "@/modules/shared/validation";
import { icmsUsesRate, pisCofinsUsesRate } from "./fiscal";
import {
  createProductSchema,
  setProductActiveSchema,
  stockMovementSchema,
  updateProductSchema,
} from "./schema";
import { foldSupplierName } from "./supplier";
import { normalizeUnit } from "./units";

const DISCRETE_UNITS = new Set(["un", "pc", "cx", "unidade"]);
const STAMP_TTL_MS = 5 * 60 * 1000;

let stampCache: { value: string; until: number } | null = null;

export function invalidateCatalogStamp() {
  stampCache = null;
}

export async function catalogStamp(force = false) {
  if (!force && stampCache && stampCache.until > Date.now()) return stampCache.value;
  const rows = await prisma.$queryRaw<{ stamp: string }[]>`
    SELECT coalesce(md5(string_agg(
      id || chr(31) || price::text || chr(31) || stock::text || chr(31) || "isActive"::text || chr(31) || coalesce("barCode", '') || chr(31) || name || chr(31) || unit || chr(31) || "updatedAt"::text || chr(31) || coalesce("imageUrl", ''),
      '|' ORDER BY id
    )), 'vazio') AS stamp
    FROM "Product"
  `;
  const value = rows[0]?.stamp ?? "vazio";
  stampCache = { value, until: Date.now() + STAMP_TTL_MS };
  return value;
}

function fiscalData(data: {
  ncm: string;
  cest?: string | null;
  cfop: string;
  origin: number;
  icmsCst: string;
  icmsRate: number;
  pisCst: string;
  pisRate: number;
  cofinsCst: string;
  cofinsRate: number;
}) {
  return {
    ncm: data.ncm,
    cest: data.cest ?? null,
    cfop: data.cfop,
    origin: data.origin,
    icmsCst: data.icmsCst,
    icmsRate: icmsUsesRate(data.icmsCst) ? data.icmsRate : 0,
    pisCst: data.pisCst,
    pisRate: pisCofinsUsesRate(data.pisCst) ? data.pisRate : 0,
    cofinsCst: data.cofinsCst,
    cofinsRate: pisCofinsUsesRate(data.cofinsCst) ? data.cofinsRate : 0,
  };
}

export async function listSupplierNames() {
  const [products, orders] = await Promise.all([
    prisma.product.findMany({
      where: { supplierName: { not: null } },
      select: { supplierName: true },
      distinct: ["supplierName"],
    }),
    prisma.purchaseOrder.findMany({
      select: { supplierName: true },
      distinct: ["supplierName"],
    }),
  ]);
  const names = new Map<string, string>();
  for (const row of [...products, ...orders]) {
    const name = row.supplierName?.replace(/\s+/g, " ").trim();
    if (!name) continue;
    const key = foldSupplierName(name);
    if (!names.has(key)) names.set(key, name);
  }
  return [...names.values()].sort((a, b) => a.localeCompare(b, "pt-BR"));
}

export async function listProducts() {
  return prisma.product.findMany({
    orderBy: { name: "asc" },
  });
}

export async function getProduct(id: string) {
  const product = await prisma.product.findUnique({ where: { id } });
  if (!product) throw new AppError("Produto não encontrado", 404);
  return product;
}

export async function searchProducts(term: string) {
  const searchInput = decodeURIComponent(term).trim();
  if (!searchInput) return [];

  return prisma.product.findMany({
    where: {
      isActive: true,
      OR: [
        { barCode: searchInput },
        {
          name: {
            contains: searchInput,
            mode: "insensitive",
          },
        },
      ],
    },
    orderBy: { name: "asc" },
  });
}

export async function createProduct(input: unknown) {
  const data = parse(createProductSchema, input);

  const created = await prisma.product.create({
    data: {
      name: data.productName,
      barCode: data.barCode ?? null,
      price: data.price,
      costPrice: data.costPrice ?? 0,
      stock: data.stock ?? 0,
      unit: data.unit?.toLowerCase() || "un",
      supplierName: data.supplierName ?? null,
      supplierVisitDays: data.supplierVisitDays ?? null,
      priceGroup: data.priceGroup ?? null,
      ...fiscalData(data),
      isActive: true,
    },
  });
  invalidateCatalogStamp();
  return created;
}

export async function updateProduct(id: string, input: unknown) {
  const data = parse(updateProductSchema, input);
  await getProduct(id);

  const updated = await prisma.product.update({
    where: { id },
    data: {
      name: data.name,
      price: data.price,
      costPrice: data.costPrice,
      stock: data.stock,
      barCode: data.barCode ?? null,
      unit: data.unit,
      supplierName: data.supplierName ?? null,
      supplierVisitDays: data.supplierVisitDays ?? null,
      ...(data.priceGroup ? { priceGroup: data.priceGroup } : {}),
      ...fiscalData(data),
    },
  });
  invalidateCatalogStamp();
  return updated;
}

export async function moveProductStock(id: string, input: unknown) {
  const data = parse(stockMovementSchema, input);
  const product = await getProduct(id);
  const quantity = data.quantity;
  const unit = normalizeUnit(product.unit);

  if (DISCRETE_UNITS.has(unit)) {
    if (!Number.isInteger(quantity)) {
      throw new AppError("Essa unidade entra em quantidade inteira", 400);
    }
  } else if (Math.abs(quantity * 1000 - Math.round(quantity * 1000)) > 1e-6) {
    throw new AppError("Use no máximo 3 casas decimais", 400);
  }

  const updated = await prisma.product.update({
    where: { id },
    data: { stock: { increment: data.direction === "IN" ? quantity : -quantity } },
  });

  invalidateCatalogStamp();
  return {
    id: updated.id,
    name: updated.name,
    unit: updated.unit,
    stock: Number(updated.stock),
    direction: data.direction,
    quantity,
  };
}

export async function setProductActive(id: string, input: unknown) {
  const data = parse(setProductActiveSchema, input);
  await getProduct(id);

  const updated = await prisma.product.update({
    where: { id },
    data: { isActive: data.isActive },
  });
  invalidateCatalogStamp();
  return updated;
}
