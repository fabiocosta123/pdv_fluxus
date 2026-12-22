"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowLeft, Trash2 } from "lucide-react";
import { MoneyInput } from "@/app/components/MoneyInput";
import { SuggestionButton, useSuggestionCursor } from "@/app/components/SuggestionButton";
import { money, showDate } from "@/app/finance/format";
import { marginPercent, priceGroup } from "@/modules/catalog/margin";
import { normalizeUnit } from "@/modules/catalog/units";
import { loadCatalog } from "@/app/lib/catalog-cache";
import { quoteLine } from "@/modules/purchases/order-line";

type CatalogProduct = {
  id: string;
  name: string;
  barCode: string | null;
  unit: string;
  price: number;
  costPrice: number | string;
  supplierName: string | null;
  priceGroup: string | null;
  isActive: boolean;
};

type DraftLine = {
  productId: string;
  name: string;
  unit: string;
  quantityText: string;
  unitCost: number;
  salePrice: number;
  priceGroupId: string | null;
};

type SavedOrder = {
  id: string;
  supplierName: string;
  sellerName: string;
  dueDate: string;
  deliveryDate: string;
  paid: boolean;
  total: number;
  receivedAt: string | null;
  createdAt: string;
  items: {
    id: string;
    productId: string;
    name: string;
    unit: string;
    quantity: number;
    unitCost: number;
    suggestedPrice: number;
    priceGroup: string | null;
    lineTotal: number;
    salePrice: number;
  }[];
};

const DISCRETE_UNITS = new Set(["un", "pc", "cx", "unidade"]);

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

function qtyLabel(value: number) {
  return value.toLocaleString("pt-BR", {
    minimumFractionDigits: Number.isInteger(value) ? 0 : 3,
    maximumFractionDigits: 3,
  });
}

export default function PurchaseOrderPage() {
  const router = useRouter();
  const today = storeToday();
  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const [orders, setOrders] = useState<SavedOrder[]>([]);
  const [supplierName, setSupplierName] = useState("");
  const [sellerName, setSellerName] = useState("");
  const [dueDate, setDueDate] = useState(today);
  const [deliveryDate, setDeliveryDate] = useState(today);
  const [paid, setPaid] = useState(false);
  const [query, setQuery] = useState("");
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([
      loadCatalog<CatalogProduct>(),
      fetch("/api/purchases/orders").then((response) => response.json().then((data) => ({ ok: response.ok, data }))),
    ])
      .then(([productResult, orderResult]) => {
        if (!active) return;
        if (productResult.ok) setProducts(productResult.data);
        else toast.error(productResult.error);
        if (orderResult.ok && Array.isArray(orderResult.data)) setOrders(orderResult.data);
        else toast.error(orderResult.data?.error || "Não foi possível carregar os pedidos");
      })
      .catch(() => {
        if (active) toast.error("Não foi possível carregar o pedido");
      });
    return () => {
      active = false;
    };
  }, []);

  const suppliers = useMemo(() => {
    const names = new Set<string>();
    for (const product of products) {
      const name = product.supplierName?.trim();
      if (name) names.add(name);
    }
    return [...names].sort((a, b) => a.localeCompare(b, "pt-BR"));
  }, [products]);

  const matches = useMemo(() => {
    const needle = normalize(query.trim());
    if (needle.length < 2) return [];
    const chosen = new Set(lines.map((line) => line.productId));
    return products
      .filter((product) => product.isActive !== false && !chosen.has(product.id))
      .filter((product) => {
        const name = normalize(product.name);
        const code = normalize(product.barCode ?? "");
        return name.includes(needle) || code.includes(needle);
      })
      .slice(0, 8);
  }, [lines, products, query]);
  const productCursor = useSuggestionCursor(matches.length);

  const quoted = lines.map((line) => {
    const quantity = parseQty(line.quantityText);
    const quote = quoteLine({
      name: line.name,
      quantity: quantity ?? 0,
      unitCost: line.unitCost,
      priceGroupId: line.priceGroupId,
    });
    return { ...line, quantity, ...quote };
  });
  const total = quoted.reduce((sum, line) => sum + line.lineTotal, 0);

  function addProduct(product: CatalogProduct) {
    if (lines.some((line) => line.productId === product.id)) {
      toast.error("Esse produto já está no pedido");
      return;
    }
    setLines((current) => [
      ...current,
      {
        productId: product.id,
        name: product.name,
        unit: normalizeUnit(product.unit),
        quantityText: "1",
        unitCost: Math.max(0, Math.round(Number(product.costPrice) || 0)),
        salePrice: Math.max(0, Math.round(Number(product.price) || 0)),
        priceGroupId: product.priceGroup,
      },
    ]);
    setSupplierName((current) => current.trim() || product.supplierName?.trim() || current);
    setQuery("");
  }

  async function saveOrder() {
    if (supplierName.trim().length < 2) {
      toast.error("Informe o fornecedor");
      return;
    }
    if (sellerName.trim().length < 2) {
      toast.error("Informe o vendedor");
      return;
    }
    if (!dueDate || !deliveryDate) {
      toast.error("Informe o vencimento e a entrega");
      return;
    }
    if (lines.length === 0) {
      toast.error("Inclua um produto");
      return;
    }

    const items = [];
    for (const line of lines) {
      const quantity = parseQty(line.quantityText);
      if (quantity == null) {
        toast.error(`Quantidade inválida em ${line.name}`);
        return;
      }
      if (DISCRETE_UNITS.has(normalizeUnit(line.unit)) && !Number.isInteger(quantity)) {
        toast.error(`${line.name} pede quantidade inteira`);
        return;
      }
      if (line.salePrice <= 0) {
        toast.error(`Informe o preço de venda de ${line.name}`);
        return;
      }
      items.push({ productId: line.productId, quantity, unitCost: line.unitCost, salePrice: line.salePrice });
    }
    if (items.reduce((sum, item) => sum + Math.round(item.unitCost * item.quantity), 0) <= 0) {
      toast.error("O pedido precisa de um valor");
      return;
    }

    setSaving(true);
    try {
      const response = await fetch("/api/purchases/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          supplierName,
          sellerName,
          dueDate,
          deliveryDate,
          paid,
          items,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        toast.error(data.error || "Não foi possível lançar o pedido");
        return;
      }
      setOrders((current) => [data, ...current].slice(0, 30));
      setLines([]);
      setSellerName("");
      setPaid(false);
      toast.success(paid ? "Pedido lançado como pago no financeiro." : "Pedido lançado em aberto no financeiro.");
    } catch {
      toast.error("Não foi possível lançar o pedido");
    } finally {
      setSaving(false);
    }
  }

  async function deleteOrder(order: SavedOrder) {
    if (order.receivedAt) {
      toast.error("Pedido já recebido. O estoque já foi atualizado.");
      return;
    }
    const ok = window.confirm(
      `Excluir o pedido de ${order.supplierName}? A conta no financeiro também sai.`,
    );
    if (!ok) return;

    setDeletingId(order.id);
    try {
      const response = await fetch(`/api/purchases/orders/${order.id}`, { method: "DELETE" });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        toast.error(data.error || "Não foi possível excluir o pedido");
        return;
      }
      setOrders((current) => current.filter((item) => item.id !== order.id));
      toast.success("Pedido excluído.");
    } catch {
      toast.error("Não foi possível excluir o pedido");
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white border-b px-6 py-4 flex items-center gap-4">
        <button
          type="button"
          onClick={() => router.push("/purchases")}
          className="p-2 rounded-xl hover:bg-gray-100"
          aria-label="Voltar"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div>
          <h1 className="text-xl font-black text-gray-800">Pedido</h1>
          <p className="text-xs text-gray-400">Pedido ao fornecedor, com custo, preço sugerido e conta no financeiro.</p>
        </div>
      </header>

      <main className="max-w-5xl mx-auto p-6 space-y-6">
        <section className="bg-white rounded-2xl border p-5 space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="text-[10px] font-black uppercase text-gray-400">
              Fornecedor
              <input
                list="order-suppliers"
                value={supplierName}
                onChange={(event) => setSupplierName(event.target.value)}
                className="mt-1 block w-full rounded-xl border px-3 py-3 text-sm font-bold text-gray-800"
                placeholder="Nome do fornecedor"
              />
              <datalist id="order-suppliers">
                {suppliers.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
            </label>
            <label className="text-[10px] font-black uppercase text-gray-400">
              Vendedor
              <input
                value={sellerName}
                onChange={(event) => setSellerName(event.target.value)}
                className="mt-1 block w-full rounded-xl border px-3 py-3 text-sm font-bold text-gray-800"
                placeholder="Nome do vendedor"
              />
            </label>
            <label className="text-[10px] font-black uppercase text-gray-400">
              Vencimento
              <input
                type="date"
                value={dueDate}
                onChange={(event) => setDueDate(event.target.value)}
                className="mt-1 block w-full rounded-xl border px-3 py-3 text-sm font-bold text-gray-800"
              />
            </label>
            <label className="text-[10px] font-black uppercase text-gray-400">
              Entrega
              <input
                type="date"
                value={deliveryDate}
                onChange={(event) => setDeliveryDate(event.target.value)}
                className="mt-1 block w-full rounded-xl border px-3 py-3 text-sm font-bold text-gray-800"
              />
            </label>
          </div>

          <label className="flex items-start gap-3 rounded-2xl border border-gray-200 bg-gray-50 p-4">
            <input
              type="checkbox"
              checked={paid}
              onChange={(event) => setPaid(event.target.checked)}
              className="mt-0.5 h-5 w-5"
            />
            <span>
              <span className="block text-sm font-black text-gray-800">Pedido já pago</span>
              <span className="block text-xs text-gray-500">
                {paid
                  ? "O valor entra no financeiro como pago."
                  : "O valor entra no financeiro em aberto, no vencimento informado."}
              </span>
            </span>
          </label>

          <div className="relative">
            <label className="text-[10px] font-black uppercase text-gray-400" htmlFor="order-product-search">
              Produto
            </label>
            <input
              id="order-product-search"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                productCursor.setIndex(-1);
              }}
              onKeyDown={(event) => {
                const action = productCursor.onKeyDown(event);
                if (action === "enter") addProduct(matches[productCursor.index]);
              }}
              placeholder="Nome ou código de barras"
              className="mt-1 block w-full rounded-xl border px-3 py-3 text-sm font-bold text-gray-800"
              autoComplete="off"
            />
            {matches.length > 0 && (
              <ul className="absolute z-10 mt-1 max-h-56 w-full overflow-auto rounded-xl border bg-white shadow-lg">
                {matches.map((product, index) => (
                  <li key={product.id}>
                    <SuggestionButton
                      active={index === productCursor.index}
                      onClick={() => addProduct(product)}
                      className="flex w-full items-center justify-between gap-3 px-3 py-3 text-left"
                    >
                      <span className="font-bold">{product.name}</span>
                      <span className="text-xs">{product.barCode}</span>
                    </SuggestionButton>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {quoted.length === 0 ? (
            <p className="rounded-2xl border border-dashed p-6 text-center text-sm text-gray-400">
              Busque um produto para incluir no pedido.
            </p>
          ) : (
            <div className="space-y-3">
              {quoted.map((line) => (
                <article key={line.productId} className="rounded-2xl border p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-black text-gray-800">{line.name}</p>
                      <p className="text-[10px] uppercase text-gray-400">{line.unit}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setLines((current) => current.filter((item) => item.productId !== line.productId))}
                      className="flex items-center gap-1 rounded-xl px-2 py-2 text-xs font-black uppercase text-red-600 hover:bg-red-50"
                      aria-label={`Excluir ${line.name}`}
                    >
                      <Trash2 className="h-4 w-4" />
                      Excluir
                    </button>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="text-[10px] font-black uppercase text-gray-400">
                      Quantidade
                      <input
                        inputMode="decimal"
                        value={line.quantityText}
                        onChange={(event) =>
                          setLines((current) =>
                            current.map((item) =>
                              item.productId === line.productId ? { ...item, quantityText: event.target.value } : item,
                            ),
                          )
                        }
                        className="mt-1 block w-full rounded-xl border px-3 py-2 text-sm font-bold text-gray-800"
                      />
                    </label>
                    <label className="text-[10px] font-black uppercase text-gray-400">
                      Custo unitário
                      <MoneyInput
                        value={line.unitCost}
                        onChange={(unitCost) =>
                          setLines((current) =>
                            current.map((item) => (item.productId === line.productId ? { ...item, unitCost } : item)),
                          )
                        }
                        className="mt-1 block w-full rounded-xl border px-3 py-2 text-sm font-bold text-gray-800"
                      />
                    </label>
                    <div>
                      <p className="text-[10px] font-black uppercase text-amber-700">Preço sugerido</p>
                      <p className="mt-1 text-lg font-black text-amber-950">{money(line.suggestedPrice)}</p>
                      <p className="text-[10px] text-amber-800">
                        {line.groupLabel} · margem {line.margin}%
                      </p>
                    </div>
                    <div>
                      <label className="text-[10px] font-black uppercase text-gray-400">
                        Preço de venda
                        <MoneyInput
                          value={line.salePrice}
                          onChange={(salePrice) =>
                            setLines((current) =>
                              current.map((item) => (item.productId === line.productId ? { ...item, salePrice } : item)),
                            )
                          }
                          className="mt-1 block w-full rounded-xl border px-3 py-2 text-sm font-bold text-gray-800"
                        />
                      </label>
                      <p className="mt-1 text-[10px] text-gray-500">
                        {marginPercent(line.unitCost, line.salePrice) == null
                          ? "margem —"
                          : `margem ${marginPercent(line.unitCost, line.salePrice)}%`}
                      </p>
                    </div>
                  </div>
                  <p className="text-right text-sm font-black text-gray-700">Linha {money(line.lineTotal)}</p>
                </article>
              ))}
            </div>
          )}

          <div className="flex flex-col gap-3 rounded-2xl bg-gray-900 p-5 text-white sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-[10px] font-black uppercase text-gray-400">Total do pedido</p>
              <p className="text-3xl font-black">{money(total)}</p>
            </div>
            <button
              type="button"
              onClick={() => void saveOrder()}
              disabled={saving}
              className="rounded-xl bg-white px-5 py-3 text-xs font-black uppercase tracking-tighter text-gray-900 disabled:opacity-60"
            >
              {saving ? "Lançando..." : "Lançar pedido"}
            </button>
          </div>
          <p className="text-xs text-gray-400">
            O preço sugerido usa a categoria do produto e o custo desta linha. Estoque, custo e preço de venda mudam quando o pedido é recebido.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-xs font-black uppercase text-gray-400">Pedidos lançados</h2>
          {orders.length === 0 && (
            <p className="rounded-2xl border bg-white p-6 text-center text-sm text-gray-400">Nenhum pedido lançado.</p>
          )}
          {orders.map((order) => (
            <article key={order.id} className="rounded-2xl border bg-white p-4 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-black uppercase text-gray-800">{order.supplierName}</p>
                  <p className="text-sm text-gray-500">Vendedor {order.sellerName}</p>
                </div>
                <div className="text-right">
                  <p className="text-xl font-black text-gray-900">{money(order.total)}</p>
                  <p className={`text-xs font-black uppercase ${order.paid ? "text-emerald-700" : "text-amber-700"}`}>
                    {order.receivedAt ? "Recebido" : order.paid ? "Pago" : "Em aberto"}
                  </p>
                  {!order.receivedAt && (
                    <button
                      type="button"
                      onClick={() => void deleteOrder(order)}
                      disabled={deletingId === order.id}
                      className="mt-2 rounded-xl border border-red-200 px-3 py-2 text-xs font-black uppercase text-red-600 hover:bg-red-50 disabled:opacity-60"
                    >
                      {deletingId === order.id ? "Excluindo..." : "Excluir"}
                    </button>
                  )}
                </div>
              </div>
              <p className="text-xs text-gray-500">
                Vencimento {showDate(order.dueDate)} · Entrega {showDate(order.deliveryDate)}
              </p>
              <ul className="space-y-1 text-sm">
                {order.items.map((item) => (
                  <li key={item.id} className="flex flex-wrap justify-between gap-2 border-t pt-2">
                    <span className="font-bold text-gray-800">
                      {qtyLabel(item.quantity)} {item.unit} · {item.name}
                    </span>
                    <span className="text-gray-600">
                      Custo {money(item.unitCost)} · Sugerido {money(item.suggestedPrice)} · Venda {money(item.salePrice)} · {priceGroup(item.priceGroup ?? "").label}
                    </span>
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </section>
      </main>
    </div>
  );
}
