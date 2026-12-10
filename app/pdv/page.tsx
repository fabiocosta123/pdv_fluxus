"use client";

import { useState, useRef, useEffect, useCallback, useMemo } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { SuggestionButton } from "@/app/components/SuggestionButton";
import { CashierModal } from "../components/CashierModal";
import { CartTable } from "./components/CartTable";
import { PaymentModal } from "./components/PaymentModal";
import { ReceiptPageStyle, SaleReceipt } from "@/app/components/SaleReceipt";
import { STORE_DEFAULTS } from "@/modules/settings/defaults";
import type { StoreSettings } from "@/modules/settings/types";
import { OpenCashierModal } from "../components/OpenCashierModal";
import type { CashierReport, CountedValues } from "@/modules/cashier/types";
import {
  CONFERENCE_METHODS,
  cardSwap,
  cashDrawerLines,
  differenceLabel,
  expectedAmount,
} from "@/modules/cashier/conference";
import { ArrowLeft } from "lucide-react";
import { ScaleWeightDialog } from "./components/ScaleWeightDialog";
import {
  findSuggestions,
  parseSaleInput,
  resolveProduct,
} from "./product-lookup";
import ProductSearch from "../components/ProductSearch";
import type { CustomerRecord } from "@/modules/customers/types";
import { customerBenefit, quoteSale, type OfferInput } from "@/modules/promotions/pricing";
import { adjustCachedStock, loadCatalog, readCachedCatalog, rememberCatalogStocks } from "@/app/lib/catalog-cache";
import { useDeliveryAlert } from "@/app/lib/delivery-alert";
import { DeliveryDesk } from "./components/DeliveryDesk";
import type { DeliveryOrderView } from "@/modules/delivery/types";
import { loadStoreSettings } from "@/app/lib/store-settings";


interface Product {
  id: string;
  name: string;
  price: number;
  barCode?: string;
  stock: number;
  unit?: string;
  isActive: boolean;
}

interface CartItem extends Product {
  quantity: number;
  subtotal: number;
}

export default function PDVPage() {
  const router = useRouter();
  const [barcode, setBarcode] = useState("");
  const [cart, setCart] = useState<CartItem[]>([]);
  const [lastLineId, setLastLineId] = useState<string | null>(null);
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [payments, setPayments] = useState<{ method: string; value: number }[]>(
    [],
  );
  const [paymentInputValue, setPaymentInputValue] = useState(0);
  const [lastSale, setLastSale] = useState<any>(null);
  const [pendingCount, setPendingCount] = useState(0);

  const [isCashModalOpen, setIsCashModalOpen] = useState(false);
  const [modalType, setModalType] = useState<
    "SANGRIA" | "APORTE" | "FECHAMENTO"
  >("SANGRIA");
  const [isProductSearchOpen, setIsProductSearchOpen] = useState(false);
  const [scaleProduct, setScaleProduct] = useState<Product | null>(null);
  const scaleOpenRef = useRef(false);
  scaleOpenRef.current = scaleProduct !== null;

  const [store, setStore] = useState<StoreSettings>(STORE_DEFAULTS);
  const [printSize, setPrintSize] = useState<"58mm" | "80mm">(STORE_DEFAULTS.printWidth);

  const printerStyles = {
    "58mm": {
      width: "w-[58mm]",
      text: "text-[10px]",
      headerText: "text-xs",
      maxChars: "max-w-[110px]",
    },
    "80mm": {
      width: "w-[80mm]",
      text: "text-xs",
      headerText: "text-sm",
      maxChars: "max-w-[180px]",
    },
  }[printSize];

  const [isCashierOpen, setIsCashierOpen] = useState(false);
  const [cashierReady, setCashierReady] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [searchResults, setSearchResults] = useState<Product[]>([]);
  const [catalog, setCatalog] = useState<Product[]>([]);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const [remoteMatches, setRemoteMatches] = useState<Product[] | null>(null);

  const [cashierSummary, setCashierSummary] = useState<CashierReport | null>(null);
  const [countedValues, setCountedValues] = useState<Partial<CountedValues>>(
    {},
  );
  const [expectedValues, setExpectedValues] = useState<CountedValues | null>(null);
  const [conferenceKey, setConferenceKey] = useState(0);

  const [customer, setCustomer] = useState<CustomerRecord | null>(null);
  const [offers, setOffers] = useState<OfferInput[]>([]);
  const [deliveryDraft, setDeliveryDraft] = useState<{
    customerName: string;
    phone: string;
    address: string;
    note: string;
    deliveryFee: number;
    pixPrepaid?: boolean;
    lockedPrices?: boolean;
  } | null>(null);
  const [loadedOrderId, setLoadedOrderId] = useState<string | null>(null);
  const [deliveryDesk, setDeliveryDesk] = useState<null | "form" | "orders">(null);
  const [openOrders, setOpenOrders] = useState<DeliveryOrderView[]>([]);
  const deliveryDeskRef = useRef<null | "form" | "orders">(null);
  deliveryDeskRef.current = deliveryDesk;
  useDeliveryAlert(setOpenOrders);

  const inputRef = useRef<HTMLInputElement>(null);
  const saleQuery = useMemo(() => parseSaleInput(barcode), [barcode]);
  const localSuggestions = useMemo(() => {
    if (!saleQuery.codeToSearch || saleQuery.isScaleLabel) {
      return { items: [] as Product[], total: 0 };
    }
    return findSuggestions(catalog, saleQuery.codeToSearch);
  }, [catalog, saleQuery]);
  const suggestions = remoteMatches ?? localSuggestions.items;
  const suggestionTotal = remoteMatches?.length ?? localSuggestions.total;

  const quote = useMemo(
    () =>
      quoteSale({
        lines: cart.map((item) => ({
          productId: item.id,
          name: item.name,
          shelfPrice: item.price,
          quantity: item.quantity,
        })),
        offers: deliveryDraft?.lockedPrices ? [] : offers,
        customerName: deliveryDraft?.lockedPrices ? null : customer?.name,
      }),
    [cart, offers, customer, deliveryDraft?.lockedPrices],
  );
  const deliveryFee = quote.internal ? 0 : Math.max(0, deliveryDraft?.deliveryFee ?? 0);
  const total = quote.total + deliveryFee;
  const cartView = cart.map((item) => {
    const line = quote.lines.find((entry) => entry.productId === item.id);
    return {
      ...item,
      subtotal: line?.subtotal ?? item.subtotal,
      discount: line?.discount ?? 0,
    };
  });
  useEffect(() => {
    if (!loadedOrderId || !deliveryDraft?.pixPrepaid || total <= 0) return;
    setPayments((current) => (current.length > 0 ? current : [{ method: "PIX", value: total }]));
  }, [loadedOrderId, deliveryDraft?.pixPrepaid, total]);

  const totalPaid = payments.reduce((acc, p) => acc + p.value, 0);
  const remaingBalance = Math.max(0, total - totalPaid);
  const change = totalPaid > total ? totalPaid - total : 0;

  useEffect(() => {
    let active = true;

    loadStoreSettings()
      .then((settings) => {
        if (!active || !settings) return;
        setStore(settings);
        setPrintSize(settings.printWidth);
      })
      .catch(() => undefined);

    fetch("/api/cashier/session")
      .then(async (response) => {
        if (!response.ok) {
          if (active) setIsCashierOpen(false);
          return;
        }
        const session = await response.json();
        if (active) setIsCashierOpen(Boolean(session));
      })
      .catch(() => {
        if (active) setIsCashierOpen(false);
      })
      .finally(() => {
        if (active) setCashierReady(true);
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/promotions/active")
      .then(async (response) => {
        if (!response.ok || !active) return;
        const data = await response.json();
        if (Array.isArray(data)) setOffers(data);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (customerBenefit(customer?.name) === "INTERNO") setPayments([]);
  }, [customer]);

  const handleOpenCashier = async (initialValue: number) => {
    try {
      const response = await fetch("/api/cashier/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ openingValue: initialValue }),
      });

      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        toast.error(data.error || "Não foi possível abrir o caixa");
        return;
      }

      setIsCashierOpen(true);
      toast.success("Caixa aberto com sucesso!");
    } catch {
      toast.error("Sem conexão para abrir o caixa");
    }
  };

  // Função de busca para o modal F1
  const handleProductLookup = (term: string) => {
    setSearchTerm(term);
    if (term.length < 2) {
      setSearchResults([]);
      return;
    }
    const localCatalog = JSON.parse(
      localStorage.getItem("localCatalog") || "[]",
    );
    const filtered = localCatalog.filter(
      (p: Product) =>
        p.name.toLowerCase().includes(term.toLowerCase()) ||
        (p.barCode ?? "").includes(term),
    );

    setSearchResults(filtered);
  };

  const finishingSale = useRef(false);

  // Finaliza venda e manda o cupom para a impressora
  const finalizarVenda = useCallback(async (nextPayments?: { method: string; value: number }[]) => {
    const listed = Array.isArray(nextPayments) ? nextPayments : payments;
    const salePayments = total === 0 ? [] : listed;
    const paid = salePayments.reduce((acc, payment) => acc + payment.value, 0);
    if (paid < total || finishingSale.current) return;
    finishingSale.current = true;

    const saleChange = Math.max(0, paid - total);
    const toastId = "venda-processando";
    toast.loading("Processando venda...", { id: toastId });

    const saleDate = new Date().toISOString();
    const saleData = {
      cart,
      payments: salePayments,
      total,
      totalPaid: paid,
      change: saleChange,
      customerId: customer?.id ?? null,
      customer: customer
        ? { name: customer.name, document: customer.document }
        : undefined,
      createdAt: saleDate,
      deliveryOrderId: loadedOrderId ?? undefined,
      delivery: deliveryDraft ?? undefined,
    };

    let completed = false;
    let serverCatalog: {
      catalogStamp?: string;
      previousStamp?: string;
      stocks?: { id: string; stock: number | string }[];
    } | null = null;

    try {
      const response = await fetch("/api/sales", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(saleData),
      });

      if (response.ok) {
        const data = await response.json();
        serverCatalog = data;
        setLastSale({
          id: data.id,
          ...saleData,
          cart: Array.isArray(data.items) ? data.items : quote.lines,
          total: data.total ?? total,
          discount: data.discount ?? quote.discount,
          date: saleDate,
        });
        toast.success("Venda online realizada!", { id: toastId });
        completed = true;
      } else if (response.status >= 500) {
        throw new Error("offline");
      } else {
        const data = await response.json().catch(() => ({}));
        toast.error(data.error || "Não foi possível concluir a venda", {
          id: toastId,
        });
      }
    } catch {
      const vendaOff = handleOfflineSave(saleData);
      setLastSale({
        id: vendaOff.idTemporario,
        ...saleData,
        cart: quote.lines,
        total,
        discount: quote.discount,
        date: saleDate,
      });
      toast.warning("Venda salva no notebook (Offline)!", { id: toastId });
      completed = true;
    } finally {
      if (!completed) {
        finishingSale.current = false;
        return;
      }
      const remembered = serverCatalog?.catalogStamp
        ? rememberCatalogStocks(
            serverCatalog.stocks ?? [],
            serverCatalog.catalogStamp,
            serverCatalog.previousStamp ?? "",
          )
        : null;
      const nextCatalog =
        remembered ??
        adjustCachedStock(
          quote.lines.map((line) => ({ productId: line.productId, quantity: line.quantity })),
        );
      if (nextCatalog) setCatalog(nextCatalog as Product[]);
      // delay para o React renderizar o conteúdo do cupom escondido
      setTimeout(() => {
        window.print();
        // Limpeza após o comando de impressão ser enviado
        setCart([]);
        setPayments([]);
        setIsPaymentModalOpen(false);
        setCustomer(null);
        setDeliveryDraft(null);
        setLoadedOrderId(null);
        setBarcode("");
        finishingSale.current = false;

        setTimeout(() => {
          setLastSale(null); // faz o componente Receipt retornar null e sumir do HTML
        }, 2000);
      }, 300);
    }
  }, [cart, payments, total, customer, quote, deliveryDraft, loadedOrderId]);

  const handleAddPayment = useCallback(
    (method: string, amount: number) => {
      if (amount <= 0 || finishingSale.current) return;

      const nextPayments = [...payments, { method, value: amount }];
      setPayments(nextPayments);
      setPaymentInputValue(0);
      toast.info(
        `${method}: ${(amount / 100).toLocaleString("pt-BR", {
          style: "currency",
          currency: "BRL",
        })} registrado!`,
      );

      const paid = nextPayments.reduce((acc, payment) => acc + payment.value, 0);
      if (paid >= total) void finalizarVenda(nextPayments);
    },
    [payments, total, finalizarVenda],
  );

  // remove ultimo item
  const removeLastItem = useCallback(() => {
    if (cart.length === 0) return;
    setCart((prev) => {
      const newCart = [...prev];
      const removed = newCart.pop();
      toast.info(`Item removido: ${removed?.name}`, {
        icon: "🗑️",
        style: { borderRadius: "10px", background: "#333", color: "#fff" },
      });
      return newCart;
    });
  }, [cart.length]);

  const handleFinalCashierProcess = useCallback(async () => {
    setLastSale(null);

    try {
      const response = await fetch("/api/cashier/session/close", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          countedMoney: countedValues["DINHEIRO"] || 0,
          countedDebit: countedValues["DÉBITO"] || 0,
          countedCredit: countedValues["CRÉDITO"] || 0,
          countedPix: countedValues["PIX"] || 0,
          countedWallet: countedValues["CARTEIRA"] || 0,
        }),
      });

      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        toast.error(data.error || "Não foi possível fechar o caixa");
        return;
      }

      const finalReport = await response.json();
      setCashierSummary(finalReport);
      setIsCashierOpen(false);
      setIsCashModalOpen(false);
      toast.success("Caixa fechado! Imprimindo resumo...");

      setTimeout(() => {
        window.print();
        setTimeout(() => {
          router.push("/");
        }, 500);
      }, 1000);
    } catch {
      toast.error("Sem conexão para fechar o caixa");
    }
  }, [countedValues, router]);

  const formatQty = (value: number) =>
    value.toLocaleString("pt-BR", {
      minimumFractionDigits: Number.isInteger(value) ? 0 : 3,
    });

  const adjustToStock = useCallback((id: string, stock: number) => {
    setCart((prev) => {
      if (stock <= 0) return prev.filter((item) => item.id !== id);
      return prev.map((item) =>
        item.id === id
          ? { ...item, quantity: stock, subtotal: Math.round(stock * item.price), stock }
          : item,
      );
    });
    toast.success(
      stock > 0 ? `Quantidade ajustada para ${formatQty(stock)}` : "Item removido",
      { id: `stock-${id}` },
    );
  }, []);

  const warnOverStock = useCallback(
    (item: { id: string; name: string; unit?: string }, stock: number) => {
      const unit = item.unit || "UN";
      const available = formatQty(stock);
      toast.warning(item.name, {
        id: `stock-${item.id}`,
        description: `Estoque: ${available} ${unit}. Cancele o item ou ajuste a quantidade.`,
        duration: 15000,
        action: {
          label: `Ajustar para ${available}`,
          onClick: () => adjustToStock(item.id, stock),
        },
        cancel: {
          label: "Cancelar item",
          onClick: () => {
            setCart((prev) => prev.filter((line) => line.id !== item.id));
            toast.info("Item removido", { id: `stock-${item.id}` });
          },
        },
      });
    },
    [adjustToStock],
  );

  const openPayment = useCallback(() => {
    if (cart.length === 0) return;
    for (const item of cart) {
      const stock = Number(item.stock);
      if (Number.isFinite(stock) && item.quantity > stock) {
        warnOverStock(item, stock);
      }
    }
    setIsPaymentModalOpen(true);
  }, [cart, warnOverStock]);

  const openConference = useCallback(async () => {
    const response = await fetch("/api/cashier/session/expected");
    const data = await response.json().catch(() => null);
    if (!response.ok || !data) {
      toast.error(data?.error || "Não foi possível carregar o valor do sistema");
      setExpectedValues(null);
    } else {
      setExpectedValues(data);
    }
    setCountedValues({});
    setConferenceKey((current) => current + 1);
    setModalType("FECHAMENTO");
    setIsCashModalOpen(true);
  }, []);

  // atalhos teclado com travas de segurança
  const handleShortcuts = useCallback(
    (key: string) => {
      // --- MODAL DE PAGAMENTO ---
      if (isPaymentModalOpen) {
        switch (key) {
          case "F1":
            handleAddPayment("DINHEIRO", paymentInputValue);
            break;
          case "F2":
            handleAddPayment("DÉBITO", paymentInputValue);
            break;
          case "F3":
            handleAddPayment("CRÉDITO", paymentInputValue);
            break;
          case "F4":
            break;
          case "Escape":
            setIsPaymentModalOpen(false);
            break;
          case "Enter":
            if (remaingBalance === 0) finalizarVenda();
            break;
        }
        return; // bloqueia outras teclas enquanto modal de pagamento está aberto
      }

      // --- MODAL DE CONSULTA DE PRODUTOS ---
      if (isProductSearchOpen) {
        if (key === "Escape") {
          setIsProductSearchOpen(false);
          setSearchTerm("");
          setSearchResults([]);
        }
        return; // bloqueia outras teclas enquanto modal de consulta está aberto
      }

      if (deliveryDeskRef.current) {
        if (key === "Escape") setDeliveryDesk(null);
        return;
      }

      // --- TELA DE VENDA NORMAL ---
      const isCartEmpty = cart.length === 0;

      switch (key) {
        case "F1":
          setIsProductSearchOpen(true);
          break;
        case "F4":
          if (isCartEmpty) {
            setModalType("SANGRIA");
            setIsCashModalOpen(true);
          } else {
            toast.error("Finalize a venda primeiro");
          }
          break;
        case "F5":
          if (isCartEmpty) {
            setModalType("APORTE");
            setIsCashModalOpen(true);
          } else {
            toast.error("Finalize a venda primeiro");
          }
          break;
        case "F8": // Cancelar Venda
          if (!isCartEmpty) {
            toast("Deseja realmente cancelar toda a venda?", {
              action: {
                label: "SIM, CANCELAR",
                onClick: () => {
                  setCart([]);
                  setPayments([]);
                  setDeliveryDraft(null);
                  setLoadedOrderId(null);
                  toast.success("Venda cancelada com sucesso!");
                },
              },
              cancel: {
                label: "NÃO",
                onClick: () => toast.dismiss(),
              },
              duration: 10000,
            });
          }
          break;
        case "F9":
          if (isCartEmpty) {
            void openConference();
          } else {
            toast.error("Finalize a venda primeiro");
          }
          break;
        case "F10":
          openPayment();
          break;
        case "Delete":
          removeLastItem();
          break;
      }
    },
    [
      isPaymentModalOpen,
      isProductSearchOpen,
      cart.length,
      paymentInputValue,
      remaingBalance,
      handleAddPayment,
      finalizarVenda,
      removeLastItem,
      openPayment,
      openConference,
    ],
  );


  const syncOfflineSales = useCallback(async () => {
    const queue = JSON.parse(localStorage.getItem("offlineSales") || "[]");
    setPendingCount(queue.length);

    if (queue.length === 0) return;

    console.log(`Sincronizando ${queue.length} vendas...`);
    const remainingSales = [];
    const syncedStocks = new Map<string, number | string>();
    let firstPrevious = "";
    let syncedStamp = "";
    let chainIntact = true;

    for (const sale of queue) {
      try {
        const response = await fetch("/api/sales", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(sale),
        });

        if (!response.ok) throw new Error();
        const data = await response.json().catch(() => ({}));
        if (Array.isArray(data.stocks)) {
          for (const item of data.stocks) {
            if (item && typeof item.id === "string") syncedStocks.set(item.id, item.stock);
          }
        }
        const previous = typeof data.previousStamp === "string" ? data.previousStamp : "";
        const stamp = typeof data.catalogStamp === "string" ? data.catalogStamp : "";
        if (!previous || !stamp || (syncedStamp && previous !== syncedStamp)) chainIntact = false;
        if (!firstPrevious) firstPrevious = previous;
        if (stamp) syncedStamp = stamp;
      } catch (error) {
        remainingSales.push(sale);
      }
    }

    if (remainingSales.length === 0 && syncedStamp) {
      const nextCatalog = rememberCatalogStocks(
        [...syncedStocks].map(([id, stock]) => ({ id, stock })),
        syncedStamp,
        chainIntact ? firstPrevious : "",
      );
      if (nextCatalog) setCatalog(nextCatalog as Product[]);
    }

    localStorage.setItem("offlineSales", JSON.stringify(remainingSales));
    setPendingCount(remainingSales.length);

    if (remainingSales.length === 0 && queue.length > 0) {
      toast.success("Todas as vendas sincronizadas!");
    }
  }, []);

  // Função para salvar offline quando a API falhar
  const handleOfflineSave = (saleData: any) => {
    const queue = JSON.parse(localStorage.getItem("offlineSales") || "[]");
    const newSale = {
      ...saleData,
      idTemporario: `OFF-${Date.now()}`,
      isOffline: true,
    };
    queue.push(newSale);
    localStorage.setItem("offlineSales", JSON.stringify(queue));
    setPendingCount(queue.length);
    return newSale;
  };

  // sincroniza venda (roda ao abrir a pagina)
  const syncProductsToLocal = useCallback(async () => {
    const result = await loadCatalog<Product>();
    if (result.ok) setCatalog(result.data);
  }, []);

  //efeitos de monitoramento
  useEffect(() => {
    setCatalog(readCachedCatalog<Product>());

    // Sincroniza vendas e catálogo ao iniciar
    syncOfflineSales();
    syncProductsToLocal();

    const interval = setInterval(syncOfflineSales, 60000);

    const handleOnline = () => {
      toast.success("Conexão restabelecida! Sincronizando...");
      syncOfflineSales();
      syncProductsToLocal();
    };

    window.addEventListener("online", handleOnline);
    return () => {
      clearInterval(interval);
      window.removeEventListener("online", handleOnline);
    };
  }, [syncOfflineSales, syncProductsToLocal]);

  // adiciona ao carrinho
  const addToCart = (product: Product, qty: number = 1) => {
    if (product.isActive === false) {
      toast.error("Este produto está inativo e não pode ser vendido!");
      return;
    }
    const stock = Number(product.stock);
    let overStock = false;
    let addedQuantity = qty;
    setCart((prev) => {
      const existing = prev.find((item) => item.id === product.id);
      const newQuantity = existing ? existing.quantity + qty : qty;
      addedQuantity = newQuantity;
      overStock = Number.isFinite(stock) && newQuantity > stock;

      if (existing) {
        return prev.map((item) =>
          item.id === product.id
            ? {
              ...item,
              quantity: newQuantity,
              subtotal: Math.round(newQuantity * item.price),
              stock: Number.isFinite(stock) ? stock : item.stock,
            }
            : item,
        );
      }

      return [
        ...prev,
        {
          ...product,
          stock: Number.isFinite(stock) ? stock : product.stock,
          quantity: qty,
          subtotal: Math.round(qty * product.price),
        },
      ];
    });

    setLastLineId(product.id);
    if (overStock) {
      warnOverStock(product, stock);
      return;
    }
    toast.success(`${formatQty(addedQuantity)}x ${product.name}`, {
      id: `success-${product.id}`,
    });
  };

  const takeDeliveryOrder = (order: DeliveryOrderView) => {
    if (cart.length > 0) {
      toast.error("Finalize ou cancele a venda atual antes de puxar o pedido");
      return;
    }
    const locked = order.source === "APP";
    const lines = order.items.map((item) => {
      const known = catalog.find((product) => product.id === item.productId);
      const price = locked ? item.price : (known?.price ?? item.price);
      return {
        id: item.productId,
        name: known?.name ?? item.name,
        price,
        barCode: known?.barCode,
        stock: Number(known?.stock ?? 0),
        unit: known?.unit,
        isActive: known?.isActive ?? true,
        quantity: item.quantity,
        subtotal: Math.round(item.quantity * price),
      };
    });
    setPayments([]);
    setCart(lines);
    setDeliveryDraft({
      customerName: order.customerName,
      phone: order.phone,
      address: order.address,
      note: order.note,
      deliveryFee: order.deliveryFee,
      pixPrepaid: order.pixPrepaid,
      lockedPrices: locked,
    });
    setLoadedOrderId(order.id);
    setDeliveryDesk(null);
    toast.success(
      order.pixPrepaid
        ? `Pedido de ${order.customerName}. Pix já pago, confirme no caixa.`
        : order.cashReceived
          ? `Pedido de ${order.customerName}. Troco para ${(order.cashReceived / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}`
          : `Pedido de ${order.customerName}. Pagamento: ${order.paymentLabel}`,
    );
  };

  // remove item específico
  const removeFromCart = (id: string) => {
    setCart((prev) => prev.filter((item) => item.id !== id));
    toast.info("Item removido", { icon: "🗑️" });
  };

  const commitFoundProduct = (product: Product, parsed = parseSaleInput(barcode)) => {
    let quantity = parsed.quantityToLoad;
    if (parsed.isScaleLabel && product.price > 0) {
      quantity = parsed.priceFromLabel / (product.price / 100);
    }
    const weighed = (product.unit ?? "").trim().toLowerCase() === "kg";
    const typedQuantity = barcode.includes("*");
    if (weighed && !parsed.isScaleLabel && !typedQuantity) {
      setScaleProduct(product);
      setBarcode("");
      setHighlightedIndex(-1);
      setRemoteMatches(null);
      return;
    }
    addToCart(product, quantity);
    setBarcode("");
    setHighlightedIndex(-1);
    setRemoteMatches(null);
    inputRef.current?.focus();
  };

  const chooseSuggestion = (list: Product[]) => {
    if (highlightedIndex >= 0 && list[highlightedIndex]) return list[highlightedIndex];
    if (list.length === 1) return list[0];
    return undefined;
  };

  // busca produto pelo código de barras ou nome
  const handleSearchProduct = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const parsed = parseSaleInput(barcode);
    if (!parsed.codeToSearch) return;

    if (remoteMatches) {
      const picked = chooseSuggestion(remoteMatches);
      if (!picked) {
        toast.error("Há mais de um produto. Escolha na lista.");
        return;
      }
      commitFoundProduct(picked, parsed);
      return;
    }

    const decision = resolveProduct(
      catalog,
      parsed.codeToSearch,
      highlightedIndex,
      parsed.isScaleLabel,
    );

    if (decision.type === "match") {
      commitFoundProduct(decision.product, parsed);
      return;
    }

    if (decision.type === "inactive") {
      toast.error("Produto inativado no estoque!");
      setBarcode("");
      return;
    }

    if (decision.type === "ambiguous") {
      toast.error("Há mais de um produto. Escolha na lista.");
      return;
    }

    try {
      const response = await fetch(
        `/api/products/search/${encodeURIComponent(parsed.codeToSearch)}`,
      );
      if (!response.ok) {
        toast.error("Produto não encontrado");
        setBarcode("");
        return;
      }

      const data = await response.json();
      const list: Product[] = Array.isArray(data) ? data : [data];
      const exact = list.find(
        (item) =>
          (item.barCode ?? "").toLowerCase() === parsed.codeToSearch.toLowerCase(),
      );
      const apiProduct = exact ?? (list.length === 1 ? list[0] : undefined);

      if (!apiProduct) {
        const visible = list
          .filter((item) => item.isActive !== false)
          .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
        if (visible.length === 0) {
          toast.error("Produto não encontrado");
          setBarcode("");
          return;
        }
        setRemoteMatches(visible);
        setHighlightedIndex(-1);
        toast.error("Há mais de um produto. Escolha na lista.");
        return;
      }

      commitFoundProduct(apiProduct, parsed);
    } catch {
      toast.error("Offline: Produto não encontrado no catálogo local");
      setBarcode("");
    }
  };

  // Monitor do Navegador
  useEffect(() => {
    // 1. Tenta sincronizar ao abrir o sistema
    syncOfflineSales();

    // 2. Escuta quando a internet volta
    const handleOnline = () => {
      toast.success("Conexão restabelecida!");
      syncOfflineSales();
    };

    window.addEventListener("online", handleOnline);
    return () => window.removeEventListener("online", handleOnline);
  }, [syncOfflineSales]);

  // atalhos teclado
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (scaleOpenRef.current) {
        if (e.key === "Escape") {
          e.preventDefault();
          setScaleProduct(null);
        }
        if (e.key === "Delete") e.preventDefault();
        return;
      }
      const blockedKeys = ["F1", "F2", "F3", "F4", "F5", "F8", "F9", "F10"];

      if (blockedKeys.includes(e.key)) {
        e.preventDefault();
        handleShortcuts(e.key); // <-- AQUI NÓS CONECTAMOS A FUNÇÃO
      }

      if (e.key === "Escape") handleShortcuts("Escape");
      if (e.key === "Delete") removeLastItem();
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleShortcuts, removeLastItem]);

  // Foco automático
  useEffect(() => {
    if (!isPaymentModalOpen && !scaleProduct && window.innerWidth > 768)
      inputRef.current?.focus();
  }, [isPaymentModalOpen, scaleProduct]);

  // define o valor no momento em que o modal abre
  useEffect(() => {
    if (isPaymentModalOpen && payments.length === 0) {
      setPaymentInputValue(remaingBalance);
    }
  }, [isPaymentModalOpen]);

  // Função para processar Sangria, Aporte e Fechamento
  const handleProcessMovement = useCallback(
    async (
      type: "SANGRIA" | "APORTE" | "FECHAMENTO",
      value: number,
      obs: string,
    ) => {
      if (type === "FECHAMENTO") return;

      try {
        const response = await fetch("/api/cashier/movements", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            type,
            value,
            note: obs,
          }),
        });

        if (!response.ok) {
          const data = await response.json().catch(() => ({}));
          toast.error(data.error || "Erro ao processar movimentação");
          return;
        }

        toast.success(
          `${type} de ${(value / 100).toLocaleString("pt-BR", {
            style: "currency",
            currency: "BRL",
          })} registrado!`,
        );
      } catch {
        toast.error("Sem conexão para registrar a movimentação");
      } finally {
        setIsCashModalOpen(false);
      }
    },
    [],
  );

  const formatCents = (cents: number) =>
    (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

  const debitDiff =
    expectedValues && countedValues.DÉBITO !== undefined
      ? countedValues.DÉBITO - expectedValues.DÉBITO
      : null;
  const creditDiff =
    expectedValues && countedValues.CRÉDITO !== undefined
      ? countedValues.CRÉDITO - expectedValues.CRÉDITO
      : null;
  const swap = debitDiff !== null && creditDiff !== null ? cardSwap(debitDiff, creditDiff) : null;

  return (
    <div className="flex h-[100dvh] flex-col overflow-hidden bg-gray-100">
      <div className="flex shrink-0 items-center gap-4 px-2 pt-2 lg:px-4 lg:pt-3">
        {/* Botão de Voltar Inteligente */}
        <button
          onClick={() => {
            if (cart.length > 0) {
              toast.error("Cancele a venda atual antes de sair!");
            } else {
              router.push("/");
            }
          }}
          className="p-2 bg-white border border-gray-200 rounded-lg hover:bg-gray-50 text-gray-500 transition-all group"
          title="Voltar ao Menu"
        >
          <ArrowLeft className="w-5 h-5 group-hover:-translate-x-1 transition-transform" />
        </button>

        <h1 className="text-xl font-black text-gray-800 tracking-tighter uppercase">
          Frente de Caixa
        </h1>
      </div>
      {/* Se o caixa não estiver aberto, mostra apenas o modal de abertura */}
      {cashierReady && !isCashierOpen && (
        <OpenCashierModal
          isOpen={true}
          onOpen={handleOpenCashier}
          onCancel={() => router.push("/")}
        />
      )}
      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden bg-gray-100 p-2 font-sans sm:flex-row sm:gap-4 sm:p-4">
        {/* COLUNA ESQUERDA: LISTA DE PRODUTOS */}
        <div className="order-2 flex min-h-[8.5rem] max-h-[42%] w-full shrink-0 flex-col overflow-hidden rounded-lg bg-white shadow-sm sm:order-1 sm:h-full sm:max-h-none sm:min-h-0 sm:w-auto sm:max-w-none sm:flex-1">
          <div className="p-3 border-b bg-blue-600 text-white flex justify-between items-center shrink-0">
            <h1 className="text-sm lg:text-xl font-bold italic">
              🛒 PDV ATIVO
            </h1>
            {/* MOSTRANDO O PENDING COUNT AQUI */}
            {pendingCount > 0 && (
              <span className="text-[10px] bg-red-500 animate-pulse px-2 py-1 rounded font-bold">
                {pendingCount} SYNC PENDENTE
              </span>
            )}
            <span className="text-xs bg-blue-900 px-2 py-1 rounded">
              CAIXA LIVRE
            </span>
          </div>

          {/* Componente extraído */}
          <CartTable cart={cartView} removeFromCart={removeFromCart} activeId={lastLineId} />
        </div>

        {/* COLUNA DIREITA: BUSCA E TOTAL */}
        {/* COLUNA DIREITA: BUSCA, ATALHOS E TOTAL */}
        <div className="order-1 flex min-h-0 w-full flex-1 flex-col gap-2 sm:order-2 sm:h-full sm:w-[46%] sm:max-w-[420px] sm:flex-none sm:shrink-0 sm:gap-3 lg:w-[450px] lg:max-w-none">
          {/* 1. CAMPO DE BUSCA */}
          <div className="relative z-20 bg-white p-3 lg:p-6 rounded-lg shadow-sm border-t-4 border-blue-600">
            <form onSubmit={handleSearchProduct}>
              <label className="text-[10px] font-bold uppercase text-gray-400 block mb-1">
                Bipar item ou buscar
              </label>
              <div className="relative">
                <input
                  ref={inputRef}
                  type="text"
                  value={barcode}
                  autoComplete="off"
                  onChange={(e) => {
                    setBarcode(e.target.value);
                    setHighlightedIndex(-1);
                    setRemoteMatches(null);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Escape") {
                      setHighlightedIndex(-1);
                      setRemoteMatches(null);
                      return;
                    }
                    if (suggestions.length === 0) return;
                    if (event.key === "ArrowDown") {
                      event.preventDefault();
                      setHighlightedIndex((current) => (current + 1) % suggestions.length);
                    } else if (event.key === "ArrowUp") {
                      event.preventDefault();
                      setHighlightedIndex((current) =>
                        current <= 0 ? suggestions.length - 1 : current - 1,
                      );
                    }
                  }}
                  className="w-full border-2 border-gray-300 rounded-lg p-3 lg:p-4 text-xl lg:text-4xl font-mono focus:border-blue-600 outline-none bg-gray-50 uppercase"
                  placeholder="CÓDIGO / NOME"
                />
                {suggestions.length > 0 && (
                  <ul className="absolute left-0 right-0 top-full z-30 mt-1 max-h-64 overflow-y-auto rounded-lg border border-gray-200 bg-white shadow-xl">
                    {suggestions.map((product, index) => (
                      <li key={product.id}>
                        <SuggestionButton
                          active={index === highlightedIndex}
                          onPointerDown={(event) => {
                            event.preventDefault();
                            commitFoundProduct(product);
                          }}
                          className="flex w-full items-center justify-between gap-3 px-3 py-3 text-left"
                        >
                          <span className="font-bold uppercase text-gray-800">
                            {product.name}
                          </span>
                          <span className="shrink-0 text-sm font-black text-blue-700">
                            {(Number(product.price) / 100).toLocaleString("pt-BR", {
                              style: "currency",
                              currency: "BRL",
                            })}
                          </span>
                        </SuggestionButton>
                      </li>
                    ))}
                    {suggestions.length > 1 && highlightedIndex < 0 && (
                      <li className="px-3 py-2 text-[10px] font-bold uppercase text-gray-400">
                        Clique no produto ou use ↓ e Enter
                      </li>
                    )}
                    {suggestionTotal > suggestions.length && (
                      <li className="px-3 py-2 text-[10px] font-bold uppercase text-gray-400">
                        Continue digitando para ver os outros{" "}
                        {suggestionTotal - suggestions.length}
                      </li>
                    )}
                  </ul>
                )}
                {!saleQuery.isScaleLabel &&
                  /\p{L}/u.test(saleQuery.codeToSearch) &&
                  suggestions.length === 0 && (
                    <p className="absolute left-0 right-0 top-full z-30 mt-1 rounded-lg border border-gray-200 bg-white px-3 py-3 text-sm text-gray-400 shadow-xl">
                      Nenhum produto encontrado.
                    </p>
                  )}
              </div>
            </form>
          </div>

          {/* 2. TECLAS DE AJUDA, OPERAÇÕES E CANCELAMENTO */}
          <div className="grid min-h-0 flex-1 content-start grid-cols-2 gap-2 overflow-auto">
            {[
              {
                key: "F1",
                label: "CONSULTA (PREÇO)",
                color: "bg-white",
                disabled: false,
              },
              {
                key: "F5",
                label: "APORTE",
                color: "bg-green-50",
                disabled: cart.length > 0,
              },
              {
                key: "F4",
                label: "SANGRIA",
                color: "bg-red-50",
                disabled: cart.length > 0,
              },
              {
                key: "DEL",
                label: "REMOVER ITEM",
                color: "bg-orange-50",
                disabled: cart.length === 0,
              },
              {
                key: "F8",
                label: "CANCELAR VENDA",
                color: "bg-red-600 text-white",
                disabled: cart.length === 0,
              },
              {
                key: "F9",
                label: "FECHAMENTO",
                color: "bg-gray-100",
                disabled: cart.length > 0,
              },
            ].map((item) => (
              <button
                key={item.key}
                onClick={() =>
                  handleShortcuts(item.key === "DEL" ? "Delete" : item.key)
                }
                disabled={item.disabled}
                className={`${item.color
                  } p-3 rounded-lg border border-gray-200 flex items-center justify-between shadow-sm transition-all ${item.disabled
                    ? "opacity-30 cursor-not-allowed grayscale"
                    : "hover:border-blue-500 active:scale-95"
                  }`}
              >
                <span
                  className={`text-[10px] font-bold uppercase ${item.key === "F8" ? "text-white" : "text-gray-500"
                    }`}
                >
                  {item.label}
                </span>
                <kbd
                  className={`px-2 py-1 rounded text-xs font-black border-b-2 ${item.key === "F8"
                    ? "bg-red-800 border-red-900"
                    : "bg-white border-gray-300"
                    }`}
                >
                  {item.key}
                </kbd>
              </button>
            ))}
          </div>

          <div className="grid shrink-0 grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setDeliveryDesk("form")}
              disabled={cart.length === 0}
              className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-3 text-[10px] font-black uppercase text-rose-700 disabled:opacity-30"
            >
              Entrega
            </button>
            <button
              type="button"
              onClick={() => setDeliveryDesk("orders")}
              className="rounded-lg border border-gray-200 bg-white px-3 py-3 text-[10px] font-black uppercase text-gray-600"
            >
              Pedidos{openOrders.length > 0 ? ` (${openOrders.length})` : ""}
            </button>
          </div>

          {/* 3. BLOCO FINANCEIRO (TOTAL + BOTÃO) - Fica na parte de baixo */}
          <div className="mt-auto flex shrink-0 flex-col gap-2 rounded-xl bg-blue-900 p-3 text-white shadow-lg lg:p-4">
            <div className="flex flex-col border-b border-blue-800 pb-2">
              <span className="text-xs font-bold uppercase tracking-widest text-blue-200">
                Total a Pagar
              </span>
              {deliveryDraft && (
                <span className="text-xs font-bold text-rose-100">
                  Entrega para {deliveryDraft.customerName}
                  {deliveryDraft.deliveryFee > 0
                    ? ` · entrega ${(deliveryDraft.deliveryFee / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}`
                    : ""}
                  {deliveryDraft.pixPrepaid ? " · Pix já pago" : ""}
                </span>
              )}
              {quote.discount > 0 && (
                <span className="text-xs font-bold text-blue-100">
                  Desconto de{" "}
                  {(quote.discount / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}
                </span>
              )}
              <div className="text-3xl font-black tabular-nums lg:text-5xl">
                {(total / 100).toLocaleString("pt-BR", {
                  style: "currency",
                  currency: "BRL",
                })}
              </div>
            </div>

            <button
              onClick={openPayment}
              disabled={cart.length === 0}
              className={`flex w-full flex-col items-center justify-center rounded-xl py-3 text-base font-black uppercase leading-tight transition-all active:scale-95 lg:py-4 lg:text-xl ${cart.length === 0
                ? "bg-blue-800 text-blue-400 cursor-not-allowed"
                : "bg-green-500 hover:bg-green-400 text-white shadow-inner"
                }`}
            >
              <span>FINALIZAR VENDA</span>
              <span className="text-[10px] opacity-70">PRESSIONE F10</span>
            </button>
          </div>
        </div>

        {scaleProduct && (
          <ScaleWeightDialog
            name={scaleProduct.name}
            price={scaleProduct.price}
            onClose={() => setScaleProduct(null)}
            onConfirm={(kg) => {
              const product = scaleProduct;
              setScaleProduct(null);
              addToCart(product, kg);
              inputRef.current?.focus();
            }}
          />
        )}

        {/* MODAIS GERENCIADOS POR ESTADO */}
        {isPaymentModalOpen && (
          <PaymentModal
            total={total}
            remaingBalance={remaingBalance}
            change={change}
            payments={payments}
            paymentInputValue={paymentInputValue}
            setPaymentInputValue={setPaymentInputValue}
            onClose={() => setIsPaymentModalOpen(false)}
            handleAddPayment={handleAddPayment}
            onFinalize={finalizarVenda}
            customer={customer}
            setCustomer={setCustomer}
            note={
              quote.internal
                ? "Consumo interno. O valor entra zerado e o estoque sai."
                : quote.discount > 0
                  ? `Desconto de ${(quote.discount / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}`
                  : null
            }
          />
        )}

        <CashierModal
          isOpen={isCashModalOpen && modalType !== "FECHAMENTO"}
          type={modalType}
          onClose={() => setIsCashModalOpen(false)}
          onConfirm={handleProcessMovement}
        />

        {deliveryDesk && (
          <DeliveryDesk
            mode={deliveryDesk}
            draft={deliveryDraft}
            orders={openOrders}
            onClose={() => setDeliveryDesk(null)}
            onSave={(draft) => {
              if (draft.customerName.length < 2 || draft.phone.length < 8 || draft.address.length < 5) {
                toast.error("Informe nome, telefone e endereço");
                return;
              }
              setDeliveryDraft(draft);
              setDeliveryDesk(null);
              toast.success("Entrega guardada nesta venda");
            }}
            onPick={takeDeliveryOrder}
          />
        )}

        <ReceiptPageStyle width={printSize} />
        <SaleReceipt lastSale={lastSale} store={store} printWidth={printSize} />

        {/* Área de Impressão do Fechamento (Só renderiza se o summary existir) */}
        {/* Área de Impressão do Fechamento (Suporte dinâmico para 58mm e 80mm) */}
        {cashierSummary && (
          <>
            {/* 1. Injeta a regra de tamanho de página do navegador para não cortar margens */}
            <div
              id="printable-area"
              className={`print-area text-black font-mono leading-tight bg-white ${printSize === "58mm" ? "print-58" : "print-80"} ${printerStyles.text}`}
            >
              <div className="text-center border-b-2 border-black pb-2 mb-2">
                <p className={`font-bold uppercase ${printerStyles.headerText}`}>{store.tradeName}</p>
                <p className="text-[9px]">{store.address}</p>
                <p className="text-[9px]">CNPJ: {store.cnpj}</p>
                <h2 className={`font-bold uppercase tracking-tight mt-2 ${printerStyles.headerText}`}>
                  Resumo de Fechamento
                </h2>
                <p className="text-[9px]">
                  {new Date(cashierSummary.closedAt).toLocaleString("pt-BR")}
                </p>
              </div>

              <div className="space-y-1 my-2">
                {Object.entries(cashierSummary.salesByMethod).map(
                  ([method, value]) => (
                    <div
                      key={method}
                      className="flex justify-between"
                    >
                      <span>{method}:</span>
                      <span>
                        {(value / 100).toLocaleString("pt-BR", {
                          style: "currency",
                          currency: "BRL",
                        })}
                      </span>
                    </div>
                  ),
                )}
                <div className="flex justify-between font-bold border-t border-black pt-1 mt-1">
                  <span>TOTAL VENDIDO:</span>
                  <span>
                    {(cashierSummary.totalSold / 100).toLocaleString("pt-BR", {
                      style: "currency",
                      currency: "BRL",
                    })}
                  </span>
                </div>
              </div>

              <div className="mt-3 border-t border-black pt-2 space-y-1">
                <p className="font-bold text-[9px] uppercase mb-1">
                  Conferência
                </p>
                {CONFERENCE_METHODS.map((method) => {
                  const diff = cashierSummary.differences[method];
                  if (
                    expectedAmount(cashierSummary, method) === 0 &&
                    cashierSummary.countedValues[method] === 0
                  ) {
                    return null;
                  }

                  return (
                    <div key={method} className="border-b border-black/20 pb-1">
                      <div className="flex justify-between font-bold">
                        <span>{method}</span>
                        <span>
                          {diff === 0
                            ? "OK"
                            : `${differenceLabel(diff)} ${(Math.abs(diff) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}`}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>ESPERADO</span>
                        <span>
                          {(expectedAmount(cashierSummary, method) / 100).toLocaleString("pt-BR", {
                            style: "currency",
                            currency: "BRL",
                          })}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>CONTADO</span>
                        <span>
                          {(cashierSummary.countedValues[method] / 100).toLocaleString("pt-BR", {
                            style: "currency",
                            currency: "BRL",
                          })}
                        </span>
                      </div>
                    </div>
                  );
                })}
                {cashierSummary.differences.DINHEIRO !== 0 && (
                  <div className="pt-1">
                    <p className="font-bold text-[9px] uppercase">Dinheiro esperado</p>
                    {cashDrawerLines(cashierSummary).map((line) => (
                      <div key={line.label} className="flex justify-between">
                        <span>{line.label.toUpperCase()}</span>
                        <span>
                          {(line.value / 100).toLocaleString("pt-BR", {
                            style: "currency",
                            currency: "BRL",
                          })}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Área de assinatura e respiro para o corte da bobina */}
              <div className="mt-8 text-center border-t border-black pt-3">
                <p className="text-[9px] uppercase">
                  __________________________
                </p>
                <p className="text-[9px] uppercase font-bold mt-0.5">
                  Assinatura do Operador
                </p>
                <div className="h-8" aria-hidden="true"></div>
              </div>
            </div>
          </>
        )}

        {/* MODAL DE CONSULTA DE PRODUTOS (F1) */}
        {isProductSearchOpen && (
          <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-start justify-center z-[200] pt-20 p-4">
            <div className="bg-white rounded-2xl w-full max-w-2xl shadow-2xl overflow-hidden">
              <div className="p-4 bg-blue-600 text-white flex justify-between items-center">
                <h3 className="font-bold uppercase italic">
                  🔍 Consulta de Preços
                </h3>
                <button
                  onClick={() => {
                    setIsProductSearchOpen(false);
                    setSearchTerm("");
                    setSearchResults([]);
                  }}
                  className="text-2xl"
                >
                  ✕
                </button>
              </div>
              <div className="p-6">
                <input
                  autoFocus
                  type="text"
                  placeholder="Digite o nome ou bipe o código..."
                  className="w-full border-2 border-blue-100 rounded-xl p-4 text-2xl outline-none focus:border-blue-600 uppercase"
                  value={searchTerm}
                  onChange={(e) => handleProductLookup(e.target.value)}
                />

                <div className="mt-4 max-h-[400px] overflow-y-auto">
                  {searchResults.map((p) => (
                    <div
                      key={p.id}
                      className="flex justify-between items-center p-4 border-b hover:bg-gray-50"
                    >
                      <div>
                        <p className="font-bold text-lg uppercase">{p.name}</p>
                        <p className="text-sm text-gray-400 font-mono">
                          {p.barCode}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-2xl font-black text-blue-700">
                          {(p.price / 100).toLocaleString("pt-BR", {
                            style: "currency",
                            currency: "BRL",
                          })}
                        </p>
                        <p
                          className={`text-xs font-bold ${p.stock > 0 ? "text-green-500" : "text-red-500"
                            }`}
                        >
                          ESTOQUE: {p.stock}
                        </p>
                      </div>
                    </div>
                  ))}
                  {searchTerm.length > 1 && searchResults.length === 0 && (
                    <p className="text-center py-8 text-gray-400">
                      Nenhum produto encontrado.
                    </p>
                  )}
                </div>
              </div>
              <div className="p-4 bg-gray-50 text-center text-[10px] text-gray-400 uppercase font-bold">
                Pressione ESC para sair
              </div>
            </div>
          </div>
        )}
        <div className="mt-4 max-h-[400px] overflow-y-auto">
          {searchResults.map((p) => (
            <div
              key={p.id}
              className="flex justify-between items-center p-4 border-b hover:bg-gray-50"
            >
              <div>
                <p className="font-bold text-lg uppercase">{p.name}</p>
                <p className="text-sm text-gray-400 font-mono">{p.barCode ?? ""}</p>
              </div>
              <div className="text-right">
                <p className="text-2xl font-black text-blue-700">
                  {(p.price / 100).toLocaleString("pt-BR", {
                    style: "currency",
                    currency: "BRL",
                  })}
                </p>
                <p
                  className={`text-xs font-bold ${p.stock > 0 ? "text-green-500" : "text-red-500"
                    }`}
                >
                  ESTOQUE: {p.stock}
                </p>

                {/* Botão para inserir na compra */}
                <button
                  onClick={() => {
                    addToCart(p);
                    setIsProductSearchOpen(false);
                    setSearchTerm("");
                    setSearchResults([]);
                  }}
                  disabled={!p.isActive}
                  className={`mt-2 px-3 py-1 rounded text-xs font-bold ${p.isActive
                    ? "bg-green-600 text-white hover:bg-green-500"
                    : "bg-gray-300 text-gray-500 cursor-not-allowed"
                    }`}
                >
                  Inserir na compra
                </button>
              </div>
            </div>
          ))}
          {searchTerm.length > 1 && searchResults.length === 0 && (
            <p className="text-center py-8 text-gray-400">
              Nenhum produto encontrado.
            </p>
          )}
        </div>
        {modalType === "FECHAMENTO" && isCashModalOpen && (
          <div className="fixed inset-0 bg-black/80 backdrop-blur-md flex items-center justify-center z-[250] p-4">
            <div className="bg-white rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
              <div className="p-6 bg-gray-900 text-white flex justify-between items-center shrink-0">
                <div>
                  <h2 className="text-xl font-black uppercase tracking-tighter">
                    Conferência de Caixa
                  </h2>
                  <p className="text-xs text-gray-400">
                    Informe o valor da maquininha e da gaveta. A quebra não impede o fechamento.
                  </p>
                </div>
                <button
                  onClick={() => setIsCashModalOpen(false)}
                  className="text-2xl"
                >
                  ✕
                </button>
              </div>

              <div key={conferenceKey} className="p-6 space-y-4 overflow-y-auto">
                {CONFERENCE_METHODS.map((method) => {
                  const expected = expectedValues?.[method];
                  const counted = countedValues[method];
                  const diff = expected !== undefined && counted !== undefined ? counted - expected : null;
                  return (
                    <div key={method} className="flex items-start gap-4">
                      <label className="w-28 pt-3 font-bold text-gray-600 text-sm" htmlFor={`count-${method}`}>
                        {method}
                      </label>
                      <div className="flex-1">
                        <div className="relative">
                          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 font-bold">
                            R$
                          </span>
                          <input
                            id={`count-${method}`}
                            type="number"
                            step="0.01"
                            placeholder="0,00"
                            className="w-full border-2 border-gray-200 rounded-lg py-3 pl-10 pr-4 text-xl font-mono focus:border-blue-600 outline-none"
                            onChange={(e) => {
                              const raw = e.target.value.trim();
                              setCountedValues((prev) => {
                                if (raw === "") {
                                  const next = { ...prev };
                                  delete next[method];
                                  return next;
                                }
                                const val = Math.round(parseFloat(raw) * 100);
                                if (!Number.isFinite(val)) return prev;
                                return { ...prev, [method]: val };
                              });
                            }}
                          />
                        </div>
                        {expected !== undefined && (
                          <p className="mt-1 text-xs text-gray-500">
                            No sistema {formatCents(expected)}
                            {diff !== null && diff !== 0 && (
                              <span className={diff < 0 ? "font-bold text-red-600" : "font-bold text-amber-700"}>
                                {" "}
                                · {differenceLabel(diff)} {formatCents(Math.abs(diff))}
                              </span>
                            )}
                            {diff === 0 && <span className="font-bold text-emerald-700"> · OK</span>}
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}

                {swap && (
                  <p className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm font-bold text-amber-900">
                    O total do cartão confere. Falta {formatCents(swap.amount)} no {swap.missing} e sobra o mesmo valor no {swap.extra}.
                  </p>
                )}

                <div className="pt-6 border-t">
                  <button
                    onClick={() => handleFinalCashierProcess()}
                    className="w-full bg-green-600 hover:bg-green-500 text-white py-4 rounded-xl font-black text-xl shadow-lg transition-all active:scale-95"
                  >
                    CONFIRMAR E IMPRIMIR RESUMO
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
