"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowLeft, Trash2 } from "lucide-react";
import { MoneyInput } from "@/app/components/MoneyInput";
import { SuggestionButton, useSuggestionCursor } from "@/app/components/SuggestionButton";
import { money, showDate } from "@/app/finance/format";
import { marginPercent } from "@/modules/catalog/margin";
import { loadCatalog } from "@/app/lib/catalog-cache";
import { discountFromOfferPrice, unitAfterDiscount, type DiscountMode, type OfferKind } from "@/modules/promotions/pricing";

type CatalogProduct = {
  id: string;
  name: string;
  barCode: string | null;
  unit: string;
  price: number;
  costPrice: number | string;
  isActive: boolean;
};

type SavedPromotion = {
  id: string;
  name: string;
  kind: OfferKind;
  mode: DiscountMode;
  amount: number;
  minQuantity: number | null;
  startsOn: string;
  endsOn: string;
  items: {
    productId: string;
    name: string;
    unit: string;
    price: number;
    costPrice: number;
  }[];
};

function storeToday() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
}

function normalize(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR");
}

function parseQty(text: string) {
  const normalized = text.trim().replace(",", ".");
  if (!/^\d+(\.\d{1,3})?$/.test(normalized)) return null;
  const value = Number(normalized);
  if (!Number.isFinite(value) || value <= 0 || value > 999999) return null;
  return value;
}

function discountLabel(mode: DiscountMode, amount: number, minQuantity: number | null) {
  const value = mode === "VALOR" ? money(amount) : `${amount}%`;
  return minQuantity == null ? value : `${value} a partir de ${minQuantity}`;
}

export default function PromotionsPage() {
  const router = useRouter();
  const today = storeToday();
  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const [promotions, setPromotions] = useState<SavedPromotion[]>([]);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<OfferKind>("PROMOCAO");
  const [mode, setMode] = useState<DiscountMode>("VALOR");
  const [amount, setAmount] = useState(0);
  const [percentText, setPercentText] = useState("");
  const [minQuantityText, setMinQuantityText] = useState("3");
  const [startsOn, setStartsOn] = useState(today);
  const [endsOn, setEndsOn] = useState(today);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([
      loadCatalog<CatalogProduct>(),
      fetch("/api/promotions").then((response) => response.json().then((data) => ({ ok: response.ok, data }))),
    ])
      .then(([productResult, promotionResult]) => {
        if (!active) return;
        if (productResult.ok) setProducts(productResult.data);
        else toast.error(productResult.error);
        if (promotionResult.ok && Array.isArray(promotionResult.data)) setPromotions(promotionResult.data);
        else toast.error(promotionResult.data?.error || "Não foi possível carregar as promoções");
      })
      .catch(() => {
        if (active) toast.error("Não foi possível carregar as promoções");
      });
    return () => {
      active = false;
    };
  }, []);

  const matches = useMemo(() => {
    const needle = normalize(query.trim());
    if (needle.length < 2) return [];
    const chosen = new Set(selected);
    return products
      .filter((product) => product.isActive !== false && !chosen.has(product.id))
      .filter((product) => {
        const label = normalize(product.name);
        const code = normalize(product.barCode ?? "");
        return label.includes(needle) || code.includes(needle);
      })
      .slice(0, 8);
  }, [products, query, selected]);
  const productCursor = useSuggestionCursor(matches.length);

  const chosen = selected
    .map((id) => products.find((product) => product.id === id))
    .filter((product): product is CatalogProduct => Boolean(product));
  const percent = Number(percentText);
  const discountAmount = mode === "PORCENTAGEM" ? (Number.isInteger(percent) ? percent : 0) : amount;
  const reference = chosen[0];
  const referenceShelf = reference ? Math.max(0, Math.round(Number(reference.price) || 0)) : 0;
  const offerPrice = referenceShelf > 0 ? unitAfterDiscount(referenceShelf, mode, discountAmount) : 0;

  function applyOfferPrice(cents: number) {
    if (referenceShelf <= 0) return;
    const discount = discountFromOfferPrice(referenceShelf, cents, mode);
    if (mode === "VALOR") {
      setAmount(discount);
      return;
    }
    setPercentText(discount > 0 ? String(discount) : "");
  }

  async function save() {
    if (name.trim().length < 2) {
      toast.error("Informe o nome da promoção");
      return;
    }
    if (!startsOn || !endsOn) {
      toast.error("Informe o início e o término");
      return;
    }
    if (selected.length === 0) {
      toast.error("Inclua um produto");
      return;
    }
    const minQuantity = kind === "CAMPANHA" ? parseQty(minQuantityText) : undefined;
    if (kind === "CAMPANHA" && minQuantity == null) {
      toast.error("Informe a partir de quantas unidades");
      return;
    }
    if (discountAmount <= 0 || (mode === "PORCENTAGEM" && discountAmount > 100)) {
      toast.error(mode === "PORCENTAGEM" ? "A porcentagem vai de 1 a 100" : "Informe o valor do desconto");
      return;
    }

    setSaving(true);
    try {
      const response = await fetch("/api/promotions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          kind,
          mode,
          amount: discountAmount,
          minQuantity,
          startsOn,
          endsOn,
          productIds: selected,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        toast.error(data.error || "Não foi possível lançar a promoção");
        return;
      }
      setPromotions((current) => [data, ...current.filter((item) => item.id !== data.id)]);
      setName("");
      setSelected([]);
      setAmount(0);
      setPercentText("");
      toast.success("Promoção lançada.");
    } catch {
      toast.error("Não foi possível lançar a promoção");
    } finally {
      setSaving(false);
    }
  }

  async function remove(id: string) {
    const response = await fetch(`/api/promotions/${id}`, { method: "DELETE" });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      toast.error(data.error || "Não foi possível apagar a promoção");
      return;
    }
    setPromotions((current) => current.filter((item) => item.id !== id));
    toast.success("Promoção apagada.");
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white border-b px-6 py-4 flex items-center gap-4">
        <button
          type="button"
          onClick={() => router.push("/")}
          className="p-2 rounded-xl hover:bg-gray-100"
          aria-label="Voltar"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div>
          <h1 className="text-xl font-black text-gray-800">Promoção</h1>
          <p className="text-xs text-gray-400">Oferta em qualquer quantidade, ou campanha a partir de tantas unidades do mesmo produto.</p>
        </div>
      </header>

      <main className="max-w-5xl mx-auto p-6 space-y-6">
        <section className="bg-white rounded-2xl border p-5 space-y-4">
          <label className="text-[10px] font-black uppercase text-gray-400">
            Nome
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              className="mt-1 block w-full rounded-xl border px-3 py-3 text-sm font-bold text-gray-800"
              placeholder="Terça verde"
            />
          </label>

          <div>
            <label className="text-[10px] font-black uppercase text-gray-400">
              Produtos
              <input
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  productCursor.setIndex(-1);
                }}
                onKeyDown={(event) => {
                  const action = productCursor.onKeyDown(event);
                  if (action !== "enter") return;
                  const product = matches[productCursor.index];
                  setSelected((current) => [...current, product.id]);
                  setQuery("");
                  productCursor.setIndex(-1);
                }}
                className="mt-1 block w-full rounded-xl border px-3 py-3 text-sm font-bold text-gray-800"
                placeholder="Nome ou código de barras"
              />
            </label>
            {matches.length > 0 && (
              <ul className="mt-2 max-h-56 overflow-auto rounded-xl border bg-white">
                {matches.map((product, index) => (
                  <li key={product.id}>
                    <SuggestionButton
                      active={index === productCursor.index}
                      onClick={() => {
                        setSelected((current) => [...current, product.id]);
                        setQuery("");
                        productCursor.setIndex(-1);
                      }}
                      className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm"
                    >
                      <span className="truncate font-bold">{product.name}</span>
                      <span className="shrink-0 font-black">{money(product.price)}</span>
                    </SuggestionButton>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {chosen.length > 0 && (
            <div className="space-y-3">
              {chosen.map((product) => {
                const cost = Math.max(0, Math.round(Number(product.costPrice) || 0));
                const offer = unitAfterDiscount(product.price, mode, discountAmount);
                const earned = marginPercent(cost, offer);
                return (
                  <article key={product.id} className="rounded-2xl border p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="font-black text-gray-800">{product.name}</p>
                        <p className="text-xs text-gray-400">Prateleira {money(product.price)}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelected((current) => current.filter((id) => id !== product.id))}
                        className="rounded-lg p-2 text-gray-400 hover:bg-red-50 hover:text-red-600"
                        aria-label={`Tirar ${product.name}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                    <p className="mt-3 text-[10px] font-black uppercase text-rose-700">Preço de oferta</p>
                    <p className="text-lg font-black text-rose-950">{money(offer)}</p>
                    <p className="text-[10px] text-rose-800">{earned == null ? "margem —" : `margem ${earned}%`}</p>
                  </article>
                );
              })}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="text-[10px] font-black uppercase text-gray-400">
              Tipo
              <select
                value={kind}
                onChange={(event) => setKind(event.target.value as OfferKind)}
                className="mt-1 block w-full rounded-xl border px-3 py-3 text-sm font-bold text-gray-800"
              >
                <option value="PROMOCAO">Promoção</option>
                <option value="CAMPANHA">Campanha</option>
              </select>
              <span className="mt-1 block text-[10px] font-bold normal-case text-gray-400">
                {kind === "CAMPANHA"
                  ? "O desconto entra a partir da quantidade do mesmo produto."
                  : "Qualquer quantidade sai com o desconto."}
              </span>
            </label>
            <label className="text-[10px] font-black uppercase text-gray-400">
              Desconto
              <select
                value={mode}
                onChange={(event) => {
                  setMode(event.target.value as DiscountMode);
                  setAmount(0);
                  setPercentText("");
                }}
                className="mt-1 block w-full rounded-xl border px-3 py-3 text-sm font-bold text-gray-800"
              >
                <option value="VALOR">Valor</option>
                <option value="PORCENTAGEM">Porcentagem</option>
              </select>
            </label>
            {mode === "VALOR" ? (
              <label className="text-[10px] font-black uppercase text-gray-400">
                Valor do desconto
                <MoneyInput
                  value={amount}
                  onChange={setAmount}
                  className="mt-1 block w-full rounded-xl border px-3 py-3 text-sm font-bold text-gray-800"
                />
              </label>
            ) : (
              <label className="text-[10px] font-black uppercase text-gray-400">
                Porcentagem
                <input
                  inputMode="numeric"
                  value={percentText}
                  onChange={(event) => setPercentText(event.target.value.replace(/\D/g, "").slice(0, 3))}
                  className="mt-1 block w-full rounded-xl border px-3 py-3 text-sm font-bold text-gray-800"
                  placeholder="10"
                />
              </label>
            )}
            <label className="text-[10px] font-black uppercase text-gray-400">
              Preço com desconto
              <MoneyInput
                value={offerPrice}
                onChange={applyOfferPrice}
                className="mt-1 block w-full rounded-xl border px-3 py-3 text-sm font-bold text-gray-800"
              />
              <span className="mt-1 block text-[10px] font-bold normal-case text-gray-400">
                {reference
                  ? `Sobre ${reference.name}. Preenche o desconto em ${mode === "VALOR" ? "valor" : "porcentagem"}.`
                  : "Inclua o produto para calcular o desconto."}
              </span>
            </label>
            {kind === "CAMPANHA" && (
              <label className="text-[10px] font-black uppercase text-gray-400">
                A partir de quantas unidades
                <input
                  inputMode="decimal"
                  value={minQuantityText}
                  onChange={(event) => setMinQuantityText(event.target.value)}
                  className="mt-1 block w-full rounded-xl border px-3 py-3 text-sm font-bold text-gray-800"
                />
                <span className="mt-1 block text-[10px] font-bold normal-case text-gray-400">
                  Exemplo: 3 cremes de leite de R$ 4,29 saem a R$ 4,19.
                </span>
              </label>
            )}
            <label className="text-[10px] font-black uppercase text-gray-400">
              Início
              <input
                type="date"
                value={startsOn}
                onChange={(event) => setStartsOn(event.target.value)}
                className="mt-1 block w-full rounded-xl border px-3 py-3 text-sm font-bold text-gray-800"
              />
            </label>
            <label className="text-[10px] font-black uppercase text-gray-400">
              Término
              <input
                type="date"
                value={endsOn}
                onChange={(event) => setEndsOn(event.target.value)}
                className="mt-1 block w-full rounded-xl border px-3 py-3 text-sm font-bold text-gray-800"
              />
            </label>
          </div>

          <button
            type="button"
            onClick={() => void save()}
            disabled={saving}
            className="rounded-xl bg-gray-900 px-5 py-3 text-xs font-black uppercase tracking-tighter text-white disabled:opacity-60"
          >
            {saving ? "Lançando..." : kind === "CAMPANHA" ? "Lançar campanha" : "Lançar promoção"}
          </button>
          <p className="text-xs text-gray-400">
            Na campanha, escolha o tipo Campanha, informe a partir de quantas unidades e o preço com desconto. Três unidades do mesmo produto, como o creme de leite, saem pelo preço de oferta. Abaixo disso, permanece o preço de prateleira.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-xs font-black uppercase text-gray-400">Promoções lançadas</h2>
          {promotions.length === 0 && (
            <p className="rounded-2xl border bg-white p-6 text-center text-sm text-gray-400">Nenhuma promoção lançada.</p>
          )}
          {promotions.map((promotion) => (
            <article key={promotion.id} className="rounded-2xl border bg-white p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-black text-gray-800">{promotion.name}</p>
                  <p className="text-xs text-gray-400">
                    {promotion.kind === "CAMPANHA" ? "Campanha" : "Promoção"} ·{" "}
                    {discountLabel(promotion.mode, promotion.amount, promotion.kind === "CAMPANHA" ? promotion.minQuantity : null)} ·{" "}
                    {showDate(promotion.startsOn)} a {showDate(promotion.endsOn)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void remove(promotion.id)}
                  className="rounded-lg p-2 text-gray-400 hover:bg-red-50 hover:text-red-600"
                  aria-label={`Apagar ${promotion.name}`}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
              <ul className="mt-3 space-y-2">
                {promotion.items.map((item) => {
                  const offer = unitAfterDiscount(item.price, promotion.mode, promotion.amount);
                  const earned = marginPercent(item.costPrice, offer);
                  return (
                    <li key={item.productId} className="text-sm text-gray-700">
                      <span className="font-bold">{item.name}</span>
                      <span className="text-gray-400">
                        {" "}
                        · oferta {money(offer)} · {earned == null ? "margem —" : `margem ${earned}%`}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </article>
          ))}
        </section>
      </main>
    </div>
  );
}
