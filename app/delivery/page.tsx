"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Bike } from "lucide-react";
import { toast } from "sonner";
import { DeliverySlip } from "@/app/components/DeliverySlip";
import { SuggestionButton, useSuggestionCursor } from "@/app/components/SuggestionButton";
import { MoneyInput } from "@/app/components/MoneyInput";
import { loadCatalog } from "@/app/lib/catalog-cache";
import { rememberDeliveryOrder, useDeliveryAlert } from "@/app/lib/delivery-alert";
import { loadStoreSettings } from "@/app/lib/store-settings";
import type { DeliveryOrderView } from "@/modules/delivery/types";
import { STORE_DEFAULTS } from "@/modules/settings/defaults";
import type { StoreSettings } from "@/modules/settings/types";

type CatalogProduct = {
  id: string;
  name: string;
  price: number;
  barCode?: string | null;
  unit?: string;
  isActive?: boolean;
};

type Line = { productId: string; name: string; price: number; quantity: string };
type KnownCustomer = { name: string; phone: string; address: string };

function fold(value: string) {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

const PAYMENTS = [
  { id: "MONEY", label: "Dinheiro" },
  { id: "DEBIT", label: "Débito" },
  { id: "CREDIT", label: "Crédito" },
  { id: "PIX", label: "Pix" },
] as const;

function money(cents: number) {
  return (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function parseQty(value: string) {
  const parsed = Number(value.replace(",", "."));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export default function DeliveryPage() {
  const router = useRouter();
  const [store, setStore] = useState<StoreSettings>(STORE_DEFAULTS);
  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const [orders, setOrders] = useState<DeliveryOrderView[]>([]);
  const [search, setSearch] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [customers, setCustomers] = useState<KnownCustomer[]>([]);
  const [nameOpen, setNameOpen] = useState(false);
  const [note, setNote] = useState("");
  const [deliveryFee, setDeliveryFee] = useState(0);
  const [cashReceived, setCashReceived] = useState(0);
  const [paymentMethod, setPaymentMethod] = useState<(typeof PAYMENTS)[number]["id"]>("PIX");
  const [lines, setLines] = useState<Line[]>([]);
  const [saving, setSaving] = useState(false);
  const [slip, setSlip] = useState<DeliveryOrderView | null>(null);
  const [filter, setFilter] = useState<"ABERTO" | "PAGO" | "ENTREGUE">("ABERTO");

  useDeliveryAlert();

  useEffect(() => {
    void loadStoreSettings().then((settings) => {
      if (settings) setStore(settings);
    });
    void loadCatalog<CatalogProduct>().then((result) => {
      if (result.ok) setProducts(result.data.filter((product) => product.isActive !== false));
    });
    void loadOrders();
    void loadCustomers();
  }, []);

  useEffect(() => {
    if (!slip) return;
    const timer = window.setTimeout(() => window.print(), 200);
    return () => window.clearTimeout(timer);
  }, [slip]);

  async function loadCustomers() {
    const response = await fetch("/api/delivery/customers");
    const data = await response.json().catch(() => []);
    if (response.ok && Array.isArray(data)) setCustomers(data);
  }

  const customerMatches = useMemo(() => {
    const term = fold(name);
    const list = term ? customers.filter((customer) => fold(customer.name).includes(term)) : customers;
    return list.slice(0, 6);
  }, [customers, name]);

  function chooseCustomer(customer: KnownCustomer) {
    setName(customer.name);
    setPhone(customer.phone);
    setAddress(customer.address);
    setNameOpen(false);
  }

  async function loadOrders() {
    const response = await fetch("/api/delivery");
    const data = await response.json().catch(() => []);
    if (response.ok && Array.isArray(data)) setOrders(data);
  }

  const matches = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (term.length < 2) return [];
    return products
      .filter(
        (product) =>
          product.name.toLowerCase().includes(term) || (product.barCode ?? "").includes(term),
      )
      .slice(0, 8);
  }, [products, search]);
  const productCursor = useSuggestionCursor(matches.length);

  const productsTotal = lines.reduce((sum, line) => {
    const quantity = parseQty(line.quantity) ?? 0;
    return sum + Math.round(line.price * quantity);
  }, 0);
  const total = productsTotal + deliveryFee;
  const change = paymentMethod === "MONEY" && cashReceived > 0 ? Math.max(0, cashReceived - total) : 0;

  function addProduct(product: CatalogProduct) {
    setLines((current) => {
      const existing = current.find((line) => line.productId === product.id);
      if (existing) {
        const quantity = parseQty(existing.quantity) ?? 0;
        return current.map((line) =>
          line.productId === product.id ? { ...line, quantity: String(quantity + 1) } : line,
        );
      }
      return [...current, { productId: product.id, name: product.name, price: product.price, quantity: "1" }];
    });
    setSearch("");
  }

  async function saveOrder() {
    const items = lines.map((line) => ({ productId: line.productId, quantity: parseQty(line.quantity) }));
    if (items.some((item) => item.quantity == null)) {
      toast.error("Informe a quantidade de cada produto");
      return;
    }
    if (paymentMethod === "MONEY" && cashReceived > 0 && cashReceived < total) {
      toast.error("O valor recebido não cobre o pedido");
      return;
    }
    setSaving(true);
    const response = await fetch("/api/delivery", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        customerName: name,
        phone,
        address,
        note,
        deliveryFee,
        cashReceived: paymentMethod === "MONEY" && cashReceived > 0 ? cashReceived : null,
        paymentMethod,
        items,
      }),
    });
    const data = await response.json().catch(() => ({}));
    setSaving(false);
    if (!response.ok) {
      toast.error(data.error || "Não foi possível lançar o pedido");
      return;
    }
    rememberDeliveryOrder(data.id);
    toast.success("Pedido lançado. O caixa pode puxar essa entrega.");
    setName("");
    setPhone("");
    setAddress("");
    setNote("");
    setDeliveryFee(0);
    setCashReceived(0);
    setLines([]);
    setFilter("ABERTO");
    await loadOrders();
    await loadCustomers();
  }

  function confirmCancel(order: DeliveryOrderView) {
    toast(`Cancelar o pedido de ${order.customerName}?`, {
      action: {
        label: "SIM, CANCELAR",
        onClick: () => void changeStatus(order, "CANCELADO"),
      },
      cancel: {
        label: "NÃO",
        onClick: () => toast.dismiss(),
      },
      duration: 10000,
    });
  }

  async function changeStatus(order: DeliveryOrderView, status: "ENTREGUE" | "CANCELADO" | "SAIU") {
    const response = await fetch(`/api/delivery/${order.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      toast.error(data.error || "Não foi possível atualizar o pedido");
      return;
    }
    toast.success(
      status === "SAIU"
        ? "O cliente foi avisado que o pedido saiu para entrega."
        : status === "ENTREGUE"
          ? "Pedido marcado como entregue."
          : "Pedido cancelado.",
    );
    await loadOrders();
  }

  const visible = orders.filter((order) => order.status === filter);

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white border-b px-6 py-4 flex items-center gap-4">
        <button type="button" onClick={() => router.push("/")} className="p-2 rounded-xl hover:bg-gray-100" aria-label="Voltar">
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="flex items-center gap-3">
          <div className="bg-rose-600 p-2 rounded-xl text-white">
            <Bike className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-black text-gray-800">Delivery</h1>
            <p className="text-xs text-gray-400">Pedidos para entrega. Os que chegarem pelo aplicativo aparecem aqui.</p>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto grid gap-6 p-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <form
          className="rounded-3xl bg-white p-6 shadow-sm space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            void saveOrder();
          }}
        >
          <h2 className="font-black text-gray-800">Novo pedido</h2>
          <label className="relative block text-xs font-bold text-gray-500">
            Nome
            <input
              required
              autoComplete="off"
              value={name}
              onFocus={() => setNameOpen(true)}
              onBlur={() => window.setTimeout(() => setNameOpen(false), 150)}
              onChange={(event) => {
                setName(event.target.value);
                setNameOpen(true);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" && nameOpen && customerMatches[0]) {
                  event.preventDefault();
                  chooseCustomer(customerMatches[0]);
                }
              }}
              className="mt-1 w-full rounded-xl border px-3 py-2 text-sm"
            />
            {nameOpen && customerMatches.length > 0 && (
              <ul className="absolute z-20 mt-1 max-h-56 w-full overflow-auto rounded-xl border bg-white shadow-lg">
                {customerMatches.map((customer) => (
                  <li key={`${customer.name}-${customer.phone}`}>
                    <button
                      type="button"
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => chooseCustomer(customer)}
                      className="w-full px-3 py-2 text-left hover:bg-rose-50"
                    >
                      <span className="block text-sm font-black text-gray-800">{customer.name}</span>
                      <span className="block text-xs font-semibold text-gray-500">
                        {customer.phone} · {customer.address}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </label>
          <label className="block text-xs font-bold text-gray-500">
            Telefone
            <input required inputMode="tel" value={phone} onChange={(event) => setPhone(event.target.value)} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm" />
          </label>
          <label className="block text-xs font-bold text-gray-500">
            Endereço
            <textarea required value={address} onChange={(event) => setAddress(event.target.value)} className="mt-1 min-h-20 w-full rounded-xl border px-3 py-2 text-sm" />
          </label>
          <label className="block text-xs font-bold text-gray-500">
            Observação
            <textarea value={note} onChange={(event) => setNote(event.target.value)} className="mt-1 min-h-16 w-full rounded-xl border px-3 py-2 text-sm" />
          </label>
          <label className="block text-xs font-bold text-gray-500">
            Valor entrega
            <MoneyInput value={deliveryFee} onChange={setDeliveryFee} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm" />
          </label>
          <div>
            <p className="text-xs font-bold text-gray-500 mb-2">Produtos</p>
            <input
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                productCursor.setIndex(-1);
              }}
              onKeyDown={(event) => {
                const action = productCursor.onKeyDown(event);
                if (action === "enter") addProduct(matches[productCursor.index]);
              }}
              placeholder="Nome ou código de barras"
              className="w-full rounded-xl border px-3 py-2 text-sm"
            />
            {matches.length > 0 && (
              <div className="mt-2 max-h-56 overflow-auto rounded-xl border">
                {matches.map((product, index) => (
                  <SuggestionButton
                    key={product.id}
                    active={index === productCursor.index}
                    onClick={() => addProduct(product)}
                    className="flex w-full items-center justify-between px-3 py-2 text-left text-sm"
                  >
                    <span>{product.name}</span>
                    <span className="font-bold">{money(product.price)}</span>
                  </SuggestionButton>
                ))}
              </div>
            )}
            <div className="mt-3 space-y-2">
              {lines.map((line) => (
                <div key={line.productId} className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 text-sm font-semibold text-gray-800">{line.name}</span>
                  <input
                    value={line.quantity}
                    onChange={(event) =>
                      setLines((current) =>
                        current.map((item) =>
                          item.productId === line.productId ? { ...item, quantity: event.target.value } : item,
                        ),
                      )
                    }
                    className="w-20 rounded-lg border px-2 py-1 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setLines((current) => current.filter((item) => item.productId !== line.productId))}
                    className="text-xs font-bold text-red-500"
                  >
                    Tirar
                  </button>
                </div>
              ))}
            </div>
          </div>
          <div>
            <p className="text-xs font-bold text-gray-500 mb-2">Forma de pagamento</p>
            <div className="grid grid-cols-2 gap-2">
              {PAYMENTS.map((payment) => (
                <button
                  key={payment.id}
                  type="button"
                  onClick={() => setPaymentMethod(payment.id)}
                  className={`rounded-xl border px-3 py-2 text-sm font-bold ${
                    paymentMethod === payment.id ? "border-rose-600 bg-rose-50 text-rose-700" : "text-gray-600"
                  }`}
                >
                  {payment.label}
                </button>
              ))}
            </div>
            {paymentMethod === "MONEY" && (
              <label className="mt-3 block text-xs font-bold text-gray-500">
                Valor recebido
                <MoneyInput value={cashReceived} onChange={setCashReceived} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm" />
                {cashReceived > 0 && cashReceived >= total && (
                  <span className="mt-1 block text-emerald-700">Troco {money(change)}</span>
                )}
              </label>
            )}
          </div>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-lg font-black text-gray-800">{money(total)}</p>
              {deliveryFee > 0 && (
                <p className="text-xs text-gray-500">
                  Produtos {money(productsTotal)} + entrega {money(deliveryFee)}
                </p>
              )}
            </div>
            <button type="submit" disabled={saving || lines.length === 0} className="rounded-xl bg-rose-600 px-5 py-3 text-sm font-black text-white disabled:opacity-40">
              {saving ? "Lançando..." : "Lançar pedido"}
            </button>
          </div>
        </form>

        <section className="space-y-4">
          <div className="flex gap-2">
            {(
              [
                ["ABERTO", "No caixa"],
                ["PAGO", "A entregar"],
                ["ENTREGUE", "Entregues"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setFilter(value)}
                className={`rounded-full px-4 py-2 text-xs font-black ${
                  filter === value ? "bg-rose-600 text-white" : "bg-white text-gray-500"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          {visible.length === 0 && (
            <p className="rounded-3xl bg-white px-6 py-10 text-center text-sm text-gray-400">Nenhum pedido nessa lista.</p>
          )}
          {visible.map((order) => (
            <article key={order.id} className="rounded-3xl bg-white p-5 shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-black text-gray-800">{order.customerName}</h3>
                  <p className="text-sm text-gray-500">{order.phone}</p>
                  <p className="text-sm text-gray-500">{order.address}</p>
                </div>
                <p className="text-sm font-black text-gray-800">{money(order.total)}</p>
              </div>
              <p className="mt-2 text-xs font-bold uppercase text-rose-600">
                {order.source === "APP" ? "Aplicativo" : "Balcão"} · {order.paymentLabel}
                {order.pixPrepaid ? " já pago" : ""}
                {order.outForDelivery ? " · saiu para entrega" : ""}
                {order.deliveryFee > 0 ? ` · entrega ${money(order.deliveryFee)}` : ""}
              </p>
              {order.note.trim() && <p className="mt-1 text-sm text-gray-600">Obs: {order.note}</p>}
              {order.cashReceived != null && order.cashReceived > 0 && (
                <p className="mt-1 text-xs font-bold text-gray-600">
                  Recebido {money(order.cashReceived)} · troco {money(order.change)}
                </p>
              )}
              <ul className="mt-2 text-sm text-gray-600">
                {order.items.map((item) => (
                  <li key={item.productId}>
                    {item.quantity.toLocaleString("pt-BR", { maximumFractionDigits: 3 })} × {item.name}
                  </li>
                ))}
              </ul>
              <div className="mt-4 flex items-center gap-2">
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => setSlip(order)} className="rounded-xl border px-3 py-2 text-xs font-black">
                    Imprimir
                  </button>
                  {!order.outForDelivery && (order.status === "ABERTO" || order.status === "PAGO") && (
                    <button type="button" onClick={() => void changeStatus(order, "SAIU")} className="rounded-xl bg-rose-600 px-3 py-2 text-xs font-black text-white">
                      Saiu para Entrega
                    </button>
                  )}
                  {order.status === "PAGO" && (
                    <button type="button" onClick={() => void changeStatus(order, "ENTREGUE")} className="rounded-xl bg-emerald-600 px-3 py-2 text-xs font-black text-white">
                      Marcar entregue
                    </button>
                  )}
                </div>
                {order.status === "ABERTO" && (
                  <button type="button" onClick={() => confirmCancel(order)} className="ml-auto shrink-0 rounded-xl border px-3 py-2 text-xs font-black text-red-600">
                    Cancelar
                  </button>
                )}
              </div>
            </article>
          ))}
        </section>
      </main>
      <DeliverySlip order={slip} store={store} printWidth={store.printWidth} />
    </div>
  );
}
