import { ReceiptPageStyle } from "@/app/components/SaleReceipt";
import { STORE_DEFAULTS } from "@/modules/settings/defaults";
import type { DeliveryOrderView } from "@/modules/delivery/types";
import type { PrintWidthId, StoreSettings } from "@/modules/settings/types";

function brl(cents: number) {
  return (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function qty(value: number) {
  return value.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
}

export function DeliverySlip({
  order,
  store = STORE_DEFAULTS,
  printWidth = "80mm",
}: {
  order: DeliveryOrderView | null;
  store?: StoreSettings;
  printWidth?: PrintWidthId;
}) {
  if (!order) return null;
  const narrow = printWidth === "58mm";
  const productsTotal = order.total - order.deliveryFee;
  const showCash = order.paymentMethod === "MONEY" && order.cashReceived != null && order.cashReceived > 0;

  return (
    <>
      <ReceiptPageStyle width={printWidth} />
      <style>{`
        @media print {
          .delivery-slip {
            position: relative !important;
            top: auto !important;
            left: auto !important;
            display: block !important;
            visibility: visible !important;
            height: auto !important;
            overflow: visible !important;
            color: #000 !important;
          }
          .delivery-slip, .delivery-slip * {
            visibility: visible !important;
            color: #000 !important;
          }
        }
      `}</style>
      <div className={`delivery-slip print-area ${narrow ? "print-58" : "print-80"} font-mono leading-tight text-black`}>
        <div className="border-b border-dashed border-black pb-2 mb-2 text-center">
          <h2 className="text-sm font-bold uppercase">{store.tradeName}</h2>
          <p className="text-[10px]">{store.address}</p>
          <p className="mt-1 text-xs font-bold uppercase">Pedido de entrega</p>
          <p className="text-[10px]">#{order.id.slice(-6).toUpperCase()}</p>
          <p className="text-[10px]">DATA: {new Date(order.createdAt).toLocaleString("pt-BR")}</p>
        </div>

        <div className="mb-2 break-words text-[11px]">
          <p className="font-bold">NOME: {order.customerName}</p>
          <p className="font-bold">TELEFONE: {order.phone}</p>
          <p className="font-bold whitespace-pre-wrap">ENDEREÇO: {order.address}</p>
          {order.note.trim() && <p className="whitespace-pre-wrap">OBS: {order.note}</p>}
        </div>

        <table className="mb-2 w-full">
          <thead>
            <tr className="border-b border-black text-left text-[10px]">
              <th className="pb-1">PRODUTO</th>
              <th className="pb-1 text-right">VALOR</th>
            </tr>
          </thead>
          <tbody className="text-[11px]">
            {order.items.map((item) => (
              <tr key={item.productId}>
                <td className="py-1 pr-2 break-words">
                  {qty(item.quantity)} {item.name}
                </td>
                <td className="py-1 text-right align-top">{brl(Math.round(item.price * item.quantity))}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="space-y-1 border-t border-black pt-1 text-[11px]">
          {order.deliveryFee > 0 && (
            <div className="flex justify-between">
              <span>VALOR ENTREGA:</span>
              <span>{brl(order.deliveryFee)}</span>
            </div>
          )}
          {order.deliveryFee > 0 && (
            <div className="flex justify-between">
              <span>PRODUTOS:</span>
              <span>{brl(productsTotal)}</span>
            </div>
          )}
          <div className="flex justify-between text-xs font-bold">
            <span>TOTAL:</span>
            <span>{brl(order.total)}</span>
          </div>
          <div className="flex justify-between">
            <span>PAGAMENTO:</span>
            <span>{order.paymentLabel}</span>
          </div>
          {showCash && (
            <>
              <div className="flex justify-between font-bold">
                <span>VALOR RECEBIDO:</span>
                <span>{brl(order.cashReceived ?? 0)}</span>
              </div>
              <div className="flex justify-between font-bold">
                <span>TROCO:</span>
                <span>{brl(order.change)}</span>
              </div>
            </>
          )}
        </div>
      </div>
    </>
  );
}
