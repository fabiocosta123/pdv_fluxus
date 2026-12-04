export type OfferKind = "PROMOCAO" | "CAMPANHA";
export type DiscountMode = "VALOR" | "PORCENTAGEM";
export type CustomerBenefit = "INTERNO" | "JULIANA";

export type OfferInput = {
  id: string;
  kind: OfferKind;
  mode: DiscountMode;
  amount: number;
  minQuantity: number | null;
  productIds: string[];
};

export type QuoteLineInput = {
  productId: string;
  name: string;
  shelfPrice: number;
  quantity: number;
};

export type QuotedLine = {
  productId: string;
  name: string;
  quantity: number;
  listPrice: number;
  priceAtSale: number;
  subtotal: number;
  discount: number;
};

export type SaleQuote = {
  lines: QuotedLine[];
  discount: number;
  total: number;
  internal: boolean;
};

const JULIANA_RATE = 0.05;

export function calendarDay(now = new Date()) {
  const iso = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  return new Date(`${iso}T00:00:00.000Z`);
}

function normalizeName(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function customerBenefit(name: string | null | undefined): CustomerBenefit | null {
  const text = normalizeName(name ?? "");
  if (text === "cliente interno" || text.startsWith("cliente interno ") || text === "interno") return "INTERNO";
  if (text === "juliana cunha silva" || text.startsWith("juliana cunha silva ")) return "JULIANA";
  return null;
}

export function discountFromOfferPrice(shelfCents: number, offerCents: number, mode: DiscountMode) {
  const shelf = Math.max(0, Math.round(shelfCents));
  const offer = Math.max(0, Math.min(shelf, Math.round(offerCents)));
  if (mode === "VALOR") return Math.max(0, shelf - offer);
  if (shelf <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round((1 - offer / shelf) * 100)));
}

export function unitAfterDiscount(shelfCents: number, mode: DiscountMode, amount: number) {
  const shelf = Math.max(0, Math.round(shelfCents));
  if (shelf === 0 || amount <= 0) return shelf;
  if (mode === "VALOR") return Math.max(0, shelf - Math.round(amount));
  const percent = Math.min(100, amount);
  return Math.max(0, Math.round(shelf * (1 - percent / 100)));
}

function offerApplies(offer: OfferInput, productId: string, quantity: number) {
  if (!offer.productIds.includes(productId)) return false;
  if (offer.kind !== "CAMPANHA") return true;
  const minimum = offer.minQuantity ?? Number.POSITIVE_INFINITY;
  return quantity + 1e-9 >= minimum;
}

function chargedUnit(shelf: number, productId: string, quantity: number, offers: OfferInput[]) {
  let unit = shelf;
  for (const offer of offers) {
    if (!offerApplies(offer, productId, quantity)) continue;
    const next = unitAfterDiscount(shelf, offer.mode, offer.amount);
    if (next < unit) unit = next;
  }
  return unit;
}

function priceLine(line: QuoteLineInput, offers: OfferInput[]): QuotedLine {
  const shelf = Math.max(0, Math.round(line.shelfPrice));
  const unit = chargedUnit(shelf, line.productId, line.quantity, offers);
  const listSubtotal = Math.round(shelf * line.quantity);
  const subtotal = Math.round(unit * line.quantity);
  return {
    productId: line.productId,
    name: line.name,
    quantity: line.quantity,
    listPrice: shelf,
    priceAtSale: unit,
    subtotal,
    discount: Math.max(0, listSubtotal - subtotal),
  };
}

export function quoteSale(input: {
  lines: QuoteLineInput[];
  offers: OfferInput[];
  customerName?: string | null;
}): SaleQuote {
  const benefit = customerBenefit(input.customerName);
  if (benefit === "INTERNO") {
    const lines = input.lines.map((line) => {
      const shelf = Math.max(0, Math.round(line.shelfPrice));
      return {
        productId: line.productId,
        name: line.name,
        quantity: line.quantity,
        listPrice: shelf,
        priceAtSale: 0,
        subtotal: 0,
        discount: 0,
      };
    });
    const discount = input.lines.reduce(
      (sum, line) => sum + Math.round(Math.max(0, line.shelfPrice) * line.quantity),
      0,
    );
    return { lines, discount, total: 0, internal: true };
  }

  const lines = input.lines.map((line) => priceLine(line, input.offers));
  const merchandise = lines.reduce((sum, line) => sum + line.subtotal, 0);
  const eligible = lines
    .filter((line) => line.discount === 0)
    .reduce((sum, line) => sum + line.subtotal, 0);
  const discount = benefit === "JULIANA" ? Math.round(eligible * JULIANA_RATE) : 0;
  return {
    lines,
    discount,
    total: Math.max(0, merchandise - discount),
    internal: false,
  };
}
