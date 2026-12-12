"use client";
import { useState, useEffect, use } from "react"; 
import { useRouter } from "next/navigation";
import { ArrowLeft, Save, Loader2, Barcode } from "lucide-react";
import { toast } from "sonner";
import { SUPPLIER_VISITS } from "@/modules/catalog/supplier";
import { normalizeUnit, PRODUCT_UNITS } from "@/modules/catalog/units";
import {
  FiscalFields,
  emptyFiscalDraft,
  fiscalDraftFromProduct,
  fiscalPayload,
  type FiscalDraft,
} from "@/app/inventory/FiscalFields";
import { SuggestedPrice } from "@/app/inventory/SuggestedPrice";
import { SupplierNameField } from "@/app/inventory/SupplierNameField";
import { ProductPhoto, removeProductPhoto, uploadProductPhoto } from "@/app/inventory/ProductPhoto";
import { classifyProduct, type PriceGroupId } from "@/modules/catalog/margin";

export default function EditProductPage({ params }: { params: Promise<{ id: string }> }) {
  const router = useRouter();
  const resolvedParams = use(params); 
  const id = resolvedParams.id;

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoRemoved, setPhotoRemoved] = useState(false);
  const [fiscal, setFiscal] = useState<FiscalDraft>(emptyFiscalDraft);
  const [formData, setFormData] = useState({
    name: "",
    price: 0,
    costPrice: 0,
    stock: 0,
    barCode: "",
    unit: "un",
    supplierName: "",
    supplierVisitDays: "",
    priceGroup: "outros" as PriceGroupId,
  });

  useEffect(() => {
    async function fetchProduct() {
      try {
        const response = await fetch(`/api/products/${id}`);
        if (!response.ok) throw new Error("Produto não encontrado");
        
        const data = await response.json();
        const toNumber = (value: unknown) => {
          const parsed = Number(value);
          return Number.isFinite(parsed) ? parsed : 0;
        };
        setFormData({
          name: data.name || "",
          price: toNumber(data.price) / 100,
          costPrice: toNumber(data.costPrice) / 100,
          stock: toNumber(data.stock),
          barCode: data.barCode || "",
          unit: normalizeUnit(data.unit),
          supplierName: data.supplierName || "",
          supplierVisitDays: data.supplierVisitDays ? String(data.supplierVisitDays) : "",
          priceGroup: data.priceGroup || classifyProduct(data.name || ""),
        });
        setImageUrl(typeof data.imageUrl === "string" ? data.imageUrl : null);
        setFiscal(fiscalDraftFromProduct(data));
      } catch (error) {
        console.error("Erro ao carregar:", error);
      } finally {
        setLoading(false);
      }
    }
    fetchProduct();
  }, [id]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const taxes = fiscalPayload(fiscal);
    if (
      taxes.icmsRate == null || taxes.pisRate == null || taxes.cofinsRate == null
      || (fiscal.icmsCst === "00" || fiscal.icmsCst === "20" ? taxes.icmsRate <= 0 : false)
      || (fiscal.pisCst === "01" || fiscal.pisCst === "49" ? taxes.pisRate <= 0 : false)
      || (fiscal.cofinsCst === "01" || fiscal.cofinsCst === "49" ? taxes.cofinsRate <= 0 : false)
    ) {
      toast.error("Informe as alíquotas dos impostos tributados, com até duas casas");
      return;
    }

    setSaving(true);

    try {
      const response = await fetch(`/api/products/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: formData.name,
          barCode: formData.barCode,
          price: Math.round(Number(formData.price) * 100),
          costPrice: Math.round(Number(formData.costPrice) * 100),
          stock: Number(formData.stock),
          unit: formData.unit,
          supplierName: formData.supplierName,
          supplierVisitDays: formData.supplierVisitDays ? Number(formData.supplierVisitDays) : null,
          priceGroup: formData.priceGroup,
          ...taxes,
        }),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => null);
        throw new Error(errorData?.error || "Erro ao salvar produto");
      }

      if (photoFile) {
        await uploadProductPhoto(id, photoFile);
      } else if (photoRemoved && imageUrl) {
        await removeProductPhoto(id);
      }

      toast.success("Produto atualizado");
      router.push("/inventory");
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Erro ao salvar produto");
    } finally {
      setSaving(false);
    }
  };

  if (loading) return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50">
      <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
    </div>
  );

  return (
    <div className="min-h-screen bg-gray-50 pb-20">
      <header className="bg-white border-b sticky top-0 z-10">
        <div className="max-w-3xl mx-auto px-4 h-16 flex items-center gap-4">
          <button onClick={() => router.back()} className="p-2 hover:bg-gray-100 rounded-full transition-colors">
            <ArrowLeft className="w-6 h-6 text-gray-600" />
          </button>
          <h1 className="text-xl font-black text-gray-800 uppercase tracking-tighter">Editar Produto</h1>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 py-8">
        <form onSubmit={handleSubmit} className="bg-white rounded-[2.5rem] shadow-sm border p-8 space-y-6">
          <ProductPhoto
            currentUrl={imageUrl}
            file={photoFile}
            removed={photoRemoved}
            onPick={(file) => {
              setPhotoFile(file);
              setPhotoRemoved(false);
            }}
            onRemove={() => {
              setPhotoFile(null);
              setPhotoRemoved(true);
            }}
          />

          {/* Nome */}
          <div>
            <label className="block text-[10px] font-black uppercase text-gray-400 mb-2 ml-1">Nome do Produto</label>
            <input
              type="text"
              required
              className="w-full p-4 bg-gray-50 border-2 border-transparent focus:border-blue-500 focus:bg-white rounded-2xl outline-none transition-all font-bold"
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
            />
          </div>

          {/* Código de Barras */}
          <div>
            <label className="block text-[10px] font-black uppercase text-gray-400 mb-2 ml-1">Código de Barras</label>
            <div className="relative">
              <Barcode className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
              <input
                type="text"
                className="w-full p-4 pl-12 bg-gray-50 border-2 border-transparent focus:border-blue-500 focus:bg-white rounded-2xl outline-none transition-all font-mono font-bold"
                value={formData.barCode}
                onChange={(e) => setFormData({ ...formData, barCode: e.target.value })}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            {/* Preço Custo */}
            <div>
              <label className="block text-[10px] font-black uppercase text-gray-400 mb-2 ml-1">Custo (R$)</label>
              <input
                type="number"
                step="0.01"
                className="w-full p-4 bg-gray-50 border-2 border-transparent focus:border-blue-500 focus:bg-white rounded-2xl outline-none transition-all font-bold text-orange-600"
                value={formData.costPrice || ""}
                onChange={(e) => setFormData({ ...formData, costPrice: parseFloat(e.target.value) || 0 })}
              />
            </div>
            {/* Preço Venda */}
            <div>
              <label className="block text-[10px] font-black uppercase text-gray-400 mb-2 ml-1">Venda (R$)</label>
              <input
                type="number"
                step="0.01"
                className="w-full p-4 bg-gray-50 border-2 border-transparent focus:border-blue-500 focus:bg-white rounded-2xl outline-none transition-all font-bold text-green-600"
                value={formData.price || ""}
                onChange={(e) => setFormData({ ...formData, price: parseFloat(e.target.value) || 0 })}
              />
            </div>
          </div>

          <SuggestedPrice
            name={formData.name}
            costCents={Math.round(Number(formData.costPrice) * 100)}
            currentCents={Math.round(Number(formData.price) * 100)}
            groupId={formData.priceGroup}
            onGroupChange={(priceGroup) => setFormData({ ...formData, priceGroup })}
            onUse={(cents) => setFormData({ ...formData, price: cents / 100 })}
          />

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-[10px] font-black uppercase text-gray-400 mb-2 ml-1">Estoque</label>
              <input
                type="number"
                step="0.001"
                min="0"
                className="w-full p-4 bg-gray-50 border-2 border-transparent focus:border-blue-500 focus:bg-white rounded-2xl outline-none transition-all font-bold text-gray-700"
                value={formData.stock}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    stock: e.target.value === "" ? 0 : Number(e.target.value),
                  })
                }
              />
            </div>
            <div>
              <label className="block text-[10px] font-black uppercase text-gray-400 mb-2 ml-1">Unidade</label>
              <select
                className="w-full p-4 bg-gray-50 border-2 border-transparent focus:border-blue-500 focus:bg-white rounded-2xl outline-none transition-all font-bold text-gray-700"
                value={formData.unit}
                onChange={(e) => setFormData({ ...formData, unit: e.target.value })}
              >
                {PRODUCT_UNITS.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
                {PRODUCT_UNITS.every((item) => item.value !== formData.unit) && (
                  <option value={formData.unit}>{formData.unit.toUpperCase()}</option>
                )}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-[10px] font-black uppercase text-gray-400 mb-2 ml-1">Fornecedor</label>
              <SupplierNameField
                value={formData.supplierName}
                onChange={(supplierName) => setFormData({ ...formData, supplierName })}
              />
            </div>
            <div>
              <label className="block text-[10px] font-black uppercase text-gray-400 mb-2 ml-1">Frequência da visita</label>
              <select
                className="w-full p-4 bg-gray-50 border-2 border-transparent focus:border-blue-500 focus:bg-white rounded-2xl outline-none transition-all font-bold text-gray-700"
                value={formData.supplierVisitDays}
                onChange={(event) => setFormData({ ...formData, supplierVisitDays: event.target.value })}
              >
                <option value="">Não informada</option>
                {SUPPLIER_VISITS.map((item) => (
                  <option key={item.days} value={item.days}>
                    {item.label}
                  </option>
                ))}
                {formData.supplierVisitDays &&
                  SUPPLIER_VISITS.every((item) => String(item.days) !== formData.supplierVisitDays) && (
                    <option value={formData.supplierVisitDays}>A cada {formData.supplierVisitDays} dias</option>
                  )}
              </select>
            </div>
          </div>

          <div className="border-t pt-6 space-y-4">
            <h2 className="font-black text-gray-800 uppercase tracking-tighter">Dados fiscais</h2>
            <FiscalFields value={fiscal} onChange={setFiscal} />
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full bg-blue-600 hover:bg-blue-700 disabled:bg-gray-400 text-white p-5 rounded-2xl font-black uppercase tracking-widest flex items-center justify-center gap-3 transition-all shadow-lg shadow-blue-100"
          >
            {saving ? <Loader2 className="w-6 h-6 animate-spin" /> : <Save className="w-6 h-6" />}
            Salvar Alterações
          </button>
        </form>
      </main>
    </div>
  );
}