"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { toast } from "sonner";
import { SuggestionButton, useSuggestionCursor } from "@/app/components/SuggestionButton";
import { loadCatalog } from "@/app/lib/catalog-cache";

type Direction = "IN" | "OUT";

type StockProduct = {
  id: string;
  name: string;
  barCode: string | null;
  stock: number | string;
  unit: string;
  isActive: boolean;
};

const DISCRETE_UNITS = new Set(["un", "pc", "cx", "unidade"]);

function stockOf(product: StockProduct) {
  const stock = Number(product.stock);
  return Number.isFinite(stock) ? stock : 0;
}

function parseQty(value: string) {
  const quantity = Number(value.trim().replace(",", "."));
  return Number.isFinite(quantity) && quantity > 0 ? quantity : null;
}

function qtyLabel(value: number) {
  const rounded = Math.round(value * 1000) / 1000;
  return rounded.toLocaleString("pt-BR", {
    minimumFractionDigits: Number.isInteger(rounded) ? 0 : 3,
    maximumFractionDigits: 3,
  });
}

export default function StockMovementPage() {
  const router = useRouter();
  const [products, setProducts] = useState<StockProduct[]>([]);
  const [direction, setDirection] = useState<Direction>("IN");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<StockProduct | null>(null);
  const [quantity, setQuantity] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    loadCatalog<StockProduct>()
      .then((result) => {
        if (result.ok) setProducts(result.data);
        else toast.error(result.error);
      })
      .catch(() => toast.error("Não foi possível carregar os produtos"));
  }, []);

  const matches = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (term.length < 2 || selected) return [];
    return products
      .filter(
        (product) =>
          product.name.toLowerCase().includes(term) || (product.barCode ?? "").toLowerCase().includes(term),
      )
      .slice(0, 8);
  }, [products, search, selected]);
  const productCursor = useSuggestionCursor(matches.length);

  const amount = parseQty(quantity);
  const current = selected ? stockOf(selected) : 0;
  const nextStock = amount == null ? null : direction === "IN" ? current + amount : current - amount;
  const wholeUnit = selected ? DISCRETE_UNITS.has(selected.unit.trim().toLowerCase()) : false;

  function choose(product: StockProduct) {
    setSelected(product);
    setSearch(product.name);
    setQuantity("");
  }

  async function submit() {
    if (!selected || saving) return;
    if (amount == null) {
      toast.error("Informe uma quantidade maior que zero");
      return;
    }
    if (wholeUnit && !Number.isInteger(amount)) {
      toast.error("Essa unidade entra em quantidade inteira");
      return;
    }
    setSaving(true);
    const response = await fetch(`/api/products/${selected.id}/stock`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ direction, quantity: amount }),
    });
    const data = await response.json().catch(() => ({}));
    setSaving(false);
    if (!response.ok) {
      toast.error(data.error || "Não foi possível lançar o estoque");
      return;
    }
    const updated = { ...selected, stock: data.stock };
    setSelected(updated);
    setProducts((currentProducts) =>
      currentProducts.map((product) => (product.id === selected.id ? { ...product, stock: data.stock } : product)),
    );
    setQuantity("");
    toast.success(direction === "IN" ? "Entrada lançada no estoque" : "Saída lançada no estoque");
  }

  return (
    <div className="min-h-screen bg-gray-50 font-sans">
      <header className="bg-white border-b px-6 py-4 flex items-center gap-4">
        <button
          type="button"
          onClick={() => router.push("/inventory")}
          className="p-2 rounded-xl hover:bg-gray-100"
          aria-label="Voltar"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div>
          <h1 className="text-xl font-black text-gray-800">Entrada / Saída</h1>
          <p className="text-xs text-gray-400">A quantidade informada soma ou tira do estoque que já existe.</p>
        </div>
      </header>

      <main className="max-w-xl mx-auto p-6 space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => setDirection("IN")}
            className={`rounded-2xl border px-4 py-4 text-sm font-black uppercase ${
              direction === "IN" ? "bg-emerald-600 text-white border-emerald-600" : "bg-white text-gray-600"
            }`}
          >
            Entrada
          </button>
          <button
            type="button"
            onClick={() => setDirection("OUT")}
            className={`rounded-2xl border px-4 py-4 text-sm font-black uppercase ${
              direction === "OUT" ? "bg-red-600 text-white border-red-600" : "bg-white text-gray-600"
            }`}
          >
            Saída
          </button>
        </div>

        <div className="bg-white rounded-2xl border p-4 space-y-3">
          <label className="block text-[10px] font-black uppercase text-gray-400">
            Produto
            <input
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setSelected(null);
                setQuantity("");
                productCursor.setIndex(-1);
              }}
              onKeyDown={(event) => {
                const action = productCursor.onKeyDown(event);
                if (action === "enter") choose(matches[productCursor.index]);
              }}
              placeholder="Nome ou código"
              className="mt-1 h-10 w-full border rounded-lg px-3 text-sm font-bold text-gray-800"
            />
          </label>
          {matches.length > 0 && (
            <div className="max-h-56 overflow-auto rounded-lg border">
              {matches.map((product, index) => (
                <SuggestionButton
                  key={product.id}
                  active={index === productCursor.index}
                  onClick={() => choose(product)}
                  className="flex w-full justify-between gap-3 px-3 py-2 text-left text-sm"
                >
                  <span className="truncate font-bold uppercase">{product.name}</span>
                  <span className="shrink-0">
                    {qtyLabel(stockOf(product))} {product.unit}
                  </span>
                </SuggestionButton>
              ))}
            </div>
          )}

          {selected && (
            <div className="space-y-3">
              <p className="text-sm text-gray-600">
                Estoque atual{" "}
                <span className="font-black text-gray-800">
                  {qtyLabel(current)} {selected.unit}
                </span>
              </p>
              <label className="block text-[10px] font-black uppercase text-gray-400">
                Quantidade
                <input
                  value={quantity}
                  onChange={(event) => setQuantity(event.target.value)}
                  inputMode="decimal"
                  placeholder={wholeUnit ? "0" : "0,000"}
                  className="mt-1 h-10 w-full border rounded-lg px-3 text-sm font-bold text-gray-800"
                />
              </label>
              {nextStock != null && (
                <p className={`text-sm font-black ${nextStock < 0 ? "text-red-600" : "text-gray-800"}`}>
                  Fica com {qtyLabel(nextStock)} {selected.unit}
                </p>
              )}
              <button
                type="button"
                disabled={saving}
                onClick={() => void submit()}
                className={`w-full rounded-lg py-3 text-xs font-black uppercase text-white disabled:opacity-50 ${
                  direction === "IN" ? "bg-emerald-600" : "bg-red-600"
                }`}
              >
                {saving ? "Lançando..." : direction === "IN" ? "Lançar entrada" : "Lançar saída"}
              </button>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
