export type DeliveryOrderView = {
  id: string;
  source: "BALCAO" | "APP";
  status: "ABERTO" | "PAGO" | "ENTREGUE" | "CANCELADO";
  customerName: string;
  phone: string;
  address: string;
  paymentMethod: "MONEY" | "PIX" | "DEBIT" | "CREDIT" | "WALLET" | "OTHER";
  paymentLabel: string;
  note: string;
  deliveryFee: number;
  cashReceived: number | null;
  pixPrepaid: boolean;
  outForDelivery: boolean;
  change: number;
  total: number;
  createdAt: string;
  items: {
    productId: string;
    name: string;
    quantity: number;
    price: number;
  }[];
};
