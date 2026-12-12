"use client";

import { useEffect, useState } from "react";
import { ImagePlus } from "lucide-react";

const MAX_EDGE = 1200;

export async function shrinkProductPhoto(file: File): Promise<File> {
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) throw new Error("Não consegui ler essa foto");
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) {
    bitmap.close();
    throw new Error("Não consegui ler essa foto");
  }
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, "image/webp", 0.8);
  });
  if (!blob) throw new Error("Não consegui ler essa foto");
  return new File([blob], "produto.webp", { type: "image/webp" });
}

export async function uploadProductPhoto(productId: string, file: File) {
  const ready = await shrinkProductPhoto(file);
  const body = new FormData();
  body.set("file", ready);
  const response = await fetch(`/api/products/${productId}/image`, {
    method: "POST",
    body,
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new Error(data?.error || "Não consegui guardar a foto");
  }
}

export async function removeProductPhoto(productId: string) {
  const response = await fetch(`/api/products/${productId}/image`, { method: "DELETE" });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new Error(data?.error || "Não consegui tirar a foto");
  }
}

export function ProductPhoto({
  currentUrl,
  file,
  removed,
  onPick,
  onRemove,
}: {
  currentUrl: string | null;
  file: File | null;
  removed: boolean;
  onPick: (file: File) => void;
  onRemove: () => void;
}) {
  const [preview, setPreview] = useState<string | null>(null);

  useEffect(() => {
    if (!file) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const shown = preview || (removed ? null : currentUrl);

  return (
    <div>
      <label className="text-[10px] font-black uppercase text-gray-400 mb-2 block ml-1">
        Foto do produto
      </label>
      <div className="flex items-center gap-4">
        <div className="h-24 w-24 shrink-0 overflow-hidden rounded-2xl bg-gray-100">
          {shown ? (
            <img src={shown} alt="Foto do produto" className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-gray-300">
              <ImagePlus size={28} />
            </div>
          )}
        </div>
        <div className="space-y-2">
          <p className="text-xs font-bold text-gray-500">Aparece no aplicativo de delivery.</p>
          <div className="flex flex-wrap gap-2">
            <label className="cursor-pointer rounded-xl bg-blue-50 px-4 py-2 text-xs font-black uppercase text-blue-700">
              Escolher foto
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                className="hidden"
                onChange={(event) => {
                  const next = event.target.files?.[0];
                  event.target.value = "";
                  if (next) onPick(next);
                }}
              />
            </label>
            {shown ? (
              <button
                type="button"
                onClick={onRemove}
                className="rounded-xl bg-gray-100 px-4 py-2 text-xs font-black uppercase text-gray-500"
              >
                Tirar foto
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
