const LIST_KEY = "localCatalog";
const STAMP_KEY = "fluxus-catalog-stamp";

export function readCachedCatalog<T>() {
  try {
    const parsed = JSON.parse(localStorage.getItem(LIST_KEY) || "[]");
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

export async function loadCatalog<T>(): Promise<{ ok: true; data: T[] } | { ok: false; error: string }> {
  const cached = readCachedCatalog<T>();
  const known = localStorage.getItem(STAMP_KEY);

  try {
    const stampResponse = await fetch("/api/products/stamp");
    if (stampResponse.ok && cached.length > 0 && known) {
      const body = await stampResponse.json().catch(() => ({}));
      if (body.stamp === known) return { ok: true, data: cached };
    }

    const response = await fetch("/api/products");
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !Array.isArray(data)) {
      if (cached.length > 0) return { ok: true, data: cached };
      return { ok: false, error: data?.error || "Não foi possível carregar os produtos" };
    }

    const stamp = response.headers.get("x-catalog-stamp");
    localStorage.setItem(LIST_KEY, JSON.stringify(data));
    if (stamp) localStorage.setItem(STAMP_KEY, stamp);
    return { ok: true, data: data as T[] };
  } catch {
    if (cached.length > 0) return { ok: true, data: cached };
    return { ok: false, error: "Não foi possível carregar os produtos" };
  }
}

export function rememberCatalogStocks(
  stocks: { id: string; stock: number | string }[],
  stamp: string,
  previousStamp: string,
) {
  if (!stamp || stocks.length === 0) return null;
  const products = readCachedCatalog<{ id: string; stock?: number | string }>();
  if (products.length === 0) return null;
  const nextStock = new Map(stocks.map((item) => [item.id, item.stock]));
  let applied = 0;
  const next = products.map((product) => {
    const stock = nextStock.get(product.id);
    if (stock === undefined) return product;
    applied += 1;
    return { ...product, stock };
  });
  if (applied !== nextStock.size) return null;
  localStorage.setItem(LIST_KEY, JSON.stringify(next));
  if (previousStamp && localStorage.getItem(STAMP_KEY) === previousStamp) {
    localStorage.setItem(STAMP_KEY, stamp);
  }
  return next;
}

export function adjustCachedStock(sold: { productId: string; quantity: number }[]) {
  if (sold.length === 0) return null;
  const products = readCachedCatalog<{ id: string; stock?: number | string }>();
  if (products.length === 0) return null;
  const next = products.map((product) => {
    const line = sold.find((item) => item.productId === product.id);
    if (!line) return product;
    const stock = Number(product.stock);
    if (!Number.isFinite(stock)) return product;
    return { ...product, stock: stock - line.quantity };
  });
  localStorage.setItem(LIST_KEY, JSON.stringify(next));
  return next;
}
