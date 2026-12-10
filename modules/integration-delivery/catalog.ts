import { prisma } from "@/lib/prisma";
import { priceGroup } from "@/modules/catalog/margin";
import { activeOffers } from "@/modules/promotions/service";
import { unitAfterDiscount, type OfferInput } from "@/modules/promotions/pricing";

export type AppCatalogProduct = {
  externalId: string;
  name: string;
  description: string | null;
  category: string;
  imageUrl: string | null;
  listPriceCents: number;
  effectivePriceCents: number;
  stock: number;
  available: boolean;
  unitLabel: string;
  offerLabel: string | null;
  offerId: string | null;
  active: boolean;
};

function bestOfferForProduct(productId: string, shelf: number, offers: OfferInput[]) {
  let unit = shelf;
  let chosen: OfferInput | null = null;
  for (const offer of offers) {
    if (!offer.productIds.includes(productId)) continue;
    // Catalog unit price uses qty=1; campaigns with minQuantity > 1 stay at shelf.
    if (offer.kind === "CAMPANHA") {
      const minimum = offer.minQuantity ?? Number.POSITIVE_INFINITY;
      if (1 + 1e-9 < minimum) continue;
    }
    const next = unitAfterDiscount(shelf, offer.mode, offer.amount);
    if (next < unit) {
      unit = next;
      chosen = offer;
    }
  }
  return { unit, offer: chosen };
}

export async function getAppCatalog(): Promise<{ products: AppCatalogProduct[]; syncedAt: string }> {
  const [products, offers] = await Promise.all([
    prisma.product.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        price: true,
        stock: true,
        unit: true,
        priceGroup: true,
        isActive: true,
      },
    }),
    activeOffers(),
  ]);

  const offerNames = new Map<string, string>();
  if (offers.length > 0) {
    const rows = await prisma.promotion.findMany({
      where: { id: { in: offers.map((offer) => offer.id) } },
      select: { id: true, name: true },
    });
    for (const row of rows) offerNames.set(row.id, row.name);
  }

  const mapped = products.map((product) => {
    const listPriceCents = product.price;
    const { unit, offer } = bestOfferForProduct(product.id, listPriceCents, offers);
    const stock = Number(product.stock);
    const categoryId = product.priceGroup || "outros";
    return {
      externalId: product.id,
      name: product.name,
      description: null,
      category: priceGroup(categoryId).label,
      imageUrl: null,
      listPriceCents,
      effectivePriceCents: unit,
      stock,
      available: stock > 0,
      unitLabel: product.unit || "UN",
      offerLabel: offer ? (offerNames.get(offer.id) ?? offer.kind) : null,
      offerId: offer?.id ?? null,
      active: product.isActive,
    } satisfies AppCatalogProduct;
  });

  return { products: mapped, syncedAt: new Date().toISOString() };
}
