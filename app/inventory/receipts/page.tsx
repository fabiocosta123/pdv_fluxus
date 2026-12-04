"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowLeft } from "lucide-react";
import { money, showDate } from "@/app/finance/format";

type ReceiptOrder = {
  id: string;
  supplierName: string;
  sellerName: string;
  dueDate: string;
  deliveryDate: string;
  paid: boolean;
  total: number;
  receivedAt: string | null;
  expenseRemaining: number;
  items: {
    id: string;
    name: string;
    unit: string;
    quantity: number;
    unitCost: number;
    salePrice: number;
  }[];
};

const METHODS = [
  { id: "DINHEIRO", label: "Dinheiro" },
  { id: "PIX", label: "Pix" },
  { id: "DEBITO", label: "Débito" },
  { id: "CREDITO", label: "Crédito" },
];

function qty(value: number) {
  return value.toLocaleString("pt-BR", {
    minimumFractionDigits: Number.isInteger(value) ? 0 : 3,
    maximumFractionDigits: 3,
  });
}

function receivedWhen(iso: string) {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(iso));
}

export default function ReceiptsPage() {
  const router = useRouter();
  const [orders, setOrders] = useState<ReceiptOrder[]>([]);
  const [methods, setMethods] = useState<Record<string, string>>({});
  const [receivingId, setReceivingId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/purchases/orders")
      .then((response) => response.json().then((data) => ({ ok: response.ok, data })))
      .then(({ ok, data }) => {
        if (!active) return;
        if (!ok || !Array.isArray(data)) {
          toast.error(data?.error || "Não foi possível carregar os pedidos");
          return;
        }
        setOrders(data);
      })
      .catch(() => {
        if (active) toast.error("Não foi possível carregar os pedidos");
      });
    return () => {
      active = false;
    };
  }, []);

  const open = orders.filter((order) => !order.receivedAt);
  const done = orders.filter((order) => order.receivedAt);

  async function receive(order: ReceiptOrder) {
    setReceivingId(order.id);
    try {
      const response = await fetch(`/api/purchases/orders/${order.id}/receive`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ method: methods[order.id] ?? "DINHEIRO" }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        toast.error(data.error || "Não foi possível receber o pedido");
        return;
      }
      setOrders((current) => current.map((item) => (item.id === order.id ? { ...item, ...data } : item)));
      toast.success(
        data.settled
          ? "Mercadoria recebida e conta baixada."
          : "Mercadoria recebida. Estoque e preços atualizados.",
      );
    } catch {
      toast.error("Não foi possível receber o pedido");
    } finally {
      setReceivingId(null);
    }
  }

  return (
    <div className="min-h-screen bg-gray-50">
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
          <h1 className="text-xl font-black text-gray-800">Recebimentos</h1>
          <p className="text-xs text-gray-400">Pedidos feitos em Compras. Receber ajusta estoque, custo e preço de venda.</p>
        </div>
      </header>

      <main className="max-w-5xl mx-auto p-6 space-y-6">
        <section className="space-y-3">
          <h2 className="text-xs font-black uppercase text-gray-400">Para receber</h2>
          {open.length === 0 && (
            <p className="rounded-2xl border bg-white p-6 text-center text-sm text-gray-400">Nenhum pedido aguardando recebimento.</p>
          )}
          {open.map((order) => (
            <OrderCard
              key={order.id}
              order={order}
              method={methods[order.id] ?? "DINHEIRO"}
              onMethod={(method) => setMethods((current) => ({ ...current, [order.id]: method }))}
              receiving={receivingId === order.id}
              onReceive={() => void receive(order)}
            />
          ))}
        </section>

        {done.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-xs font-black uppercase text-gray-400">Recebidos</h2>
            {done.map((order) => (
              <OrderCard key={order.id} order={order} />
            ))}
          </section>
        )}
      </main>
    </div>
  );
}

function OrderCard({
  order,
  method,
  onMethod,
  receiving,
  onReceive,
}: {
  order: ReceiptOrder;
  method?: string;
  onMethod?: (method: string) => void;
  receiving?: boolean;
  onReceive?: () => void;
}) {
  const waiting = !order.receivedAt;
  const openBill = waiting && order.expenseRemaining > 0;

  return (
    <article className="rounded-2xl border bg-white p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-black uppercase text-gray-800">{order.supplierName}</p>
          <p className="text-sm text-gray-500">Vendedor {order.sellerName}</p>
        </div>
        <div className="text-right">
          <p className="text-xl font-black text-gray-900">{money(order.total)}</p>
          <p className={`text-xs font-black uppercase ${waiting ? "text-amber-700" : "text-emerald-700"}`}>
            {waiting ? (openBill ? "Em aberto" : "Conta paga") : "Recebido"}
          </p>
        </div>
      </div>
      <p className="text-xs text-gray-500">
        Entrega {showDate(order.deliveryDate)} · Vencimento {showDate(order.dueDate)}
        {order.receivedAt ? ` · Recebido ${receivedWhen(order.receivedAt)}` : ""}
      </p>
      <ul className="space-y-1 text-sm">
        {order.items.map((item) => (
          <li key={item.id} className="flex flex-wrap justify-between gap-2 border-t pt-2">
            <span className="font-bold text-gray-800">
              {qty(item.quantity)} {item.unit} · {item.name}
            </span>
            <span className="text-gray-600">
              Custo {money(item.unitCost)} · Venda {money(item.salePrice)}
            </span>
          </li>
        ))}
      </ul>
      {waiting && (
        <div className="flex flex-col gap-3 border-t pt-3 sm:flex-row sm:items-end">
          {openBill && onMethod && (
            <label className="text-[10px] font-black uppercase text-gray-400">
              Baixa da conta
              <select
                value={method}
                onChange={(event) => onMethod(event.target.value)}
                className="mt-1 block rounded-xl border px-3 py-2 text-sm font-bold text-gray-800"
              >
                {METHODS.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="flex-1 text-xs text-gray-500">
            {openBill
              ? `Entra no estoque, grava custo e preço de venda, e baixa ${money(order.expenseRemaining)}.`
              : "A conta já está paga. Entra no estoque e grava custo e preço de venda."}
          </div>
          <button
            type="button"
            onClick={onReceive}
            disabled={receiving}
            className="rounded-xl bg-gray-900 px-5 py-3 text-xs font-black uppercase tracking-tighter text-white disabled:opacity-60"
          >
            {receiving ? "Recebendo..." : "Receber"}
          </button>
        </div>
      )}
    </article>
  );
}
