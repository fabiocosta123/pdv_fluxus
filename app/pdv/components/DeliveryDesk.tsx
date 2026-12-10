"use client";

import { useState } from "react";
import { MoneyInput } from "@/app/components/MoneyInput";
import type { DeliveryOrderView } from "@/modules/delivery/types";

type Draft = {
  customerName: string;
  phone: string;
  address: string;
  note: string;
  deliveryFee: number;
};

export function DeliveryDesk({
  mode,
  draft,
  orders,
  onClose,
  onSave,
  onPick,
}: {
  mode: "form" | "orders";
  draft: Draft | null;
  orders: DeliveryOrderView[];
  onClose: () => void;
  onSave: (draft: Draft) => void;
  onPick: (order: DeliveryOrderView) => void;
}) {
  const [form, setForm] = useState<Draft>({
    customerName: draft?.customerName ?? "",
    phone: draft?.phone ?? "",
    address: draft?.address ?? "",
    note: draft?.note ?? "",
    deliveryFee: draft?.deliveryFee ?? 0,
  });

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center">
      <div className="max-h-[90vh] w-full max-w-lg overflow-auto rounded-3xl bg-white p-6 shadow-2xl">
        <div className="mb-4 flex items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-black text-gray-800">
              {mode === "form" ? "Entrega" : "Pedidos para o caixa"}
            </h2>
            <p className="text-xs text-gray-400">
              {mode === "form"
                ? "Quem está comprando no mercado e quer receber em casa."
                : "Pedidos lançados no Delivery ou que chegarem pelo aplicativo."}
            </p>
          </div>
          <button type="button" onClick={onClose} className="text-sm font-bold text-gray-500">
            Fechar
          </button>
        </div>

        {mode === "form" ? (
          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              onSave({
                customerName: form.customerName.trim(),
                phone: form.phone.trim(),
                address: form.address.trim(),
                note: form.note.trim(),
                deliveryFee: form.deliveryFee,
              });
            }}
          >
            <label className="block text-xs font-bold text-gray-500">
              Nome
              <input
                required
                value={form.customerName}
                onChange={(event) => setForm({ ...form, customerName: event.target.value })}
                className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-semibold text-gray-800"
              />
            </label>
            <label className="block text-xs font-bold text-gray-500">
              Telefone
              <input
                required
                inputMode="tel"
                value={form.phone}
                onChange={(event) => setForm({ ...form, phone: event.target.value })}
                className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-semibold text-gray-800"
              />
            </label>
            <label className="block text-xs font-bold text-gray-500">
              Endereço
              <textarea
                required
                value={form.address}
                onChange={(event) => setForm({ ...form, address: event.target.value })}
                className="mt-1 min-h-20 w-full rounded-xl border px-3 py-2 text-sm font-semibold text-gray-800"
              />
            </label>
            <label className="block text-xs font-bold text-gray-500">
              Observação
              <textarea
                value={form.note}
                onChange={(event) => setForm({ ...form, note: event.target.value })}
                className="mt-1 min-h-16 w-full rounded-xl border px-3 py-2 text-sm font-semibold text-gray-800"
              />
            </label>
            <label className="block text-xs font-bold text-gray-500">
              Valor entrega
              <MoneyInput
                value={form.deliveryFee}
                onChange={(deliveryFee) => setForm({ ...form, deliveryFee })}
                className="mt-1 w-full rounded-xl border px-3 py-2 text-sm font-semibold text-gray-800"
              />
            </label>
            <button type="submit" className="w-full rounded-xl bg-rose-600 py-3 text-sm font-black text-white">
              Guardar entrega nesta venda
            </button>
          </form>
        ) : (
          <div className="space-y-3">
            {orders.length === 0 && (
              <p className="rounded-2xl bg-gray-50 px-4 py-6 text-center text-sm text-gray-400">
                Nenhum pedido aguardando o caixa.
              </p>
            )}
            {orders.map((order) => (
              <button
                key={order.id}
                type="button"
                onClick={() => onPick(order)}
                className="w-full rounded-2xl border p-4 text-left hover:border-rose-400"
              >
                <p className="font-black text-gray-800">{order.customerName}</p>
                <p className="text-xs text-gray-500">{order.address}</p>
                <p className="text-xs text-gray-500">{order.phone}</p>
                <p className="mt-1 text-xs font-bold text-gray-600">
                  {order.items.length} {order.items.length === 1 ? "item" : "itens"} · {order.paymentLabel}
                  {order.pixPrepaid ? " já pago" : ""}
                  {order.outForDelivery ? " · saiu" : ""} ·{" "}
                  {(order.total / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}
                </p>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
