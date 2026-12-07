import { Fragment } from "react";
import { formatDocument } from "@/modules/customers/document";
import { STORE_DEFAULTS } from "@/modules/settings/defaults";
import type { PrintWidthId, StoreSettings } from "@/modules/settings/types";

interface ReceiptProps {
  lastSale: {
    id: string;
    total: number;
    cart: any[];
    payments: any[];
    createdAt: string;
    change?: number;
    discount?: number;
    status?: string;
    customer?: {
      name: string;
      document: string;
    };
    delivery?: {
      customerName: string;
      phone: string;
      address: string;
      note?: string;
      deliveryFee?: number;
    };
  } | null;
  store?: StoreSettings;
  printWidth?: PrintWidthId;
}

export function ReceiptPageStyle({ width }: { width: PrintWidthId }) {
  const narrow = width === "58mm";
  return (
    <style>{`
      @media print {
        @page { size: ${narrow ? "58mm auto" : "80mm auto"}; margin: 0; }
        html, body { width: ${narrow ? "48mm" : "72mm"} !important; margin: 0 !important; padding: 0 !important; }
      }
    `}</style>
  );
}

function brl(cents: number) {
  return (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export const SaleReceipt = ({ lastSale, store = STORE_DEFAULTS, printWidth = "80mm" }: ReceiptProps) => {
  if (!lastSale) return null;

  const narrow = printWidth === "58mm";
  const walletDebt = lastSale.payments.reduce((sum: number, payment: { method?: string; value?: number }) => {
    const method = String(payment.method ?? "").toUpperCase();
    if (method !== "CARTEIRA" && method !== "WALLET") return sum;
    return sum + Number(payment.value ?? 0);
  }, 0);
  const itemDiscount = lastSale.cart.reduce(
    (sum: number, item: { discount?: number }) => sum + Math.max(0, Number(item.discount) || 0),
    0,
  );
  const saleDiscount = Math.max(0, Number(lastSale.discount) || 0);
  const payable = Math.max(0, Number(lastSale.total) || 0);
  const purchaseTotal = payable + saleDiscount + itemDiscount;
  const paidByMethod: { method: string; value: number }[] = [];
  for (const payment of lastSale.payments as { method?: string; value?: number }[]) {
    const method = String(payment.method ?? "").trim();
    const value = Number(payment.value) || 0;
    if (!method || value <= 0) continue;
    const current = paidByMethod.find((row) => row.method === method);
    if (current) current.value += value;
    else paidByMethod.push({ method, value });
  }

  return (
    <>
    <ReceiptPageStyle width={printWidth} />
    <div className={`print-area ${narrow ? "print-58" : "print-80"} font-mono leading-tight text-black`}>
      <div className="text-center border-b border-dashed border-black pb-2 mb-2">
        <h2 className="text-sm font-bold uppercase">{store.tradeName}</h2>
        <p className="text-[10px]">{store.address}</p>
        <p className="text-[10px]">CNPJ: {store.cnpj}</p>
        {store.phone && <p className="text-[10px]">{store.phone}</p>}
      </div>

      <div className="mb-2 text-[10px]">
        <p>DATA: {new Date(lastSale.createdAt).toLocaleString("pt-BR")}</p>
        <p>PEDIDO: #{lastSale.id.toString().slice(-6).toUpperCase()}</p>
        {lastSale.status === "CANCELED" && <p className="font-bold">ESTORNADA</p>}
      </div>

      {/* Dentro do Receipt.tsx */}
      {lastSale.customer?.name || lastSale.customer?.document ? (
        <div className="border-b border-dashed border-black pb-2 mb-2 text-[10px]">
          <p className="font-bold">CLIENTE:</p>
          {lastSale.customer.name && (
            <p>NOME: {lastSale.customer.name.toUpperCase()}</p>
          )}
          {lastSale.customer.document && (
            <p>CPF/CNPJ: {formatDocument(lastSale.customer.document)}</p>
          )}
        </div>
      ) : null}

      {lastSale.delivery && (
        <div className="mb-2 break-words border-b border-dashed border-black pb-2 text-[11px]">
          <p className="font-bold">ENTREGA</p>
          <p className="font-bold">NOME: {lastSale.delivery.customerName}</p>
          <p className="font-bold">TELEFONE: {lastSale.delivery.phone}</p>
          <p className="font-bold whitespace-pre-wrap">ENDEREÇO: {lastSale.delivery.address}</p>
          {lastSale.delivery.note?.trim() && (
            <p className="whitespace-pre-wrap">OBS: {lastSale.delivery.note}</p>
          )}
        </div>
      )}

      <table className="w-full mb-2">
        <thead>
          <tr className="border-b border-black text-left text-[10px]">
            <th className="pb-1">DESC</th>
            <th className="pb-1 text-center">QTD</th>
            <th className="pb-1 text-right">VALOR</th>
          </tr>
        </thead>
        <tbody className="text-[10px]">
          {lastSale.cart.map((item: any, i: number) => (
            <Fragment key={i}>
              <tr>
                <td className="py-1 break-words">{lastSale.delivery ? item.name : item.name.substring(0, 18)}</td>
                <td className="py-1 text-center">{item.quantity.toFixed(2)}</td>
                <td className="py-1 text-right">
                  {(item.subtotal / 100).toFixed(2)}
                </td>
              </tr>
              {item.discount > 0 && (
                <tr>
                  <td colSpan={3} className="pb-1 text-[10px]">
                    Desconto em {item.name} de {brl(item.discount)}
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>

      <div className="border-t border-black pt-1 space-y-1">
        {(lastSale.discount ?? 0) > 0 && (
          <p className="text-[10px]">
            Desconto de {brl(lastSale.discount ?? 0)}
          </p>
        )}
        <div className="flex justify-between text-[10px]">
          <span>TOTAL DA COMPRA:</span>
          <span>{brl(purchaseTotal)}</span>
        </div>
        {(lastSale.delivery?.deliveryFee ?? 0) > 0 && (
          <div className="flex justify-between text-[10px]">
            <span>VALOR ENTREGA:</span>
            <span>{brl(lastSale.delivery?.deliveryFee ?? 0)}</span>
          </div>
        )}
        <div className="flex justify-between font-bold text-sm">
          <span>TOTAL A PAGAR:</span>
          <span>{brl(payable)}</span>
        </div>

        {paidByMethod.map((payment) => {
          const cash = payment.method.toUpperCase() === "DINHEIRO";
          return (
            <div key={payment.method} className="flex justify-between text-[10px]">
              <span>{lastSale.delivery && cash ? "VALOR RECEBIDO:" : `${payment.method}:`}</span>
              <span>{brl(payment.value)}</span>
            </div>
          );
        })}

        {((lastSale.change ?? 0) > 0 ||
          (lastSale.delivery &&
            paidByMethod.some((payment) => payment.method.toUpperCase() === "DINHEIRO"))) && (
          <div className="flex justify-between text-[10px] italic">
            <span>TROCO:</span>
            <span>{brl(lastSale.change ?? 0)}</span>
          </div>
        )}
      </div>

      {walletDebt > 0 && (
        <div className="mt-3 border-t border-dashed border-black pt-2 text-center text-[10px] uppercase">
          <p>Reconheço a dívida de {(walletDebt / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })} desta compra e me comprometo a pagá-la.</p>
          <p className="mt-4">Assinatura</p>
          <p className="mt-3">______________________________</p>
        </div>
      )}

      <div className="mt-4 text-center text-[10px] border-t border-dashed border-black pt-2 uppercase">
        {store.footer && <p>{store.footer}</p>}
        <p>Desenvolvido por Fluxus Technology</p>
        <p>(13) 99628-5971</p>
      </div>
    </div>
    </>
  );
};
