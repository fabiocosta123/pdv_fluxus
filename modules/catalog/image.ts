import { put } from "@vercel/blob";
import sharp from "sharp";
import { prisma } from "@/lib/prisma";
import { AppError } from "@/modules/shared/errors";
import { getProduct, invalidateCatalogStamp } from "./service";

const MAX_BYTES = 4 * 1024 * 1024;

export async function storeProductImage(id: string, file: { type: string; bytes: Buffer }) {
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    throw new AppError("O armazenamento de imagens ainda não está ligado", 503);
  }
  if (file.bytes.length === 0 || file.bytes.length > MAX_BYTES) {
    throw new AppError("A foto precisa ter até 4 MB", 400);
  }
  const type = file.type.toLowerCase();
  if (type && !type.startsWith("image/") && type !== "application/octet-stream") {
    throw new AppError("Envie uma foto JPG, PNG ou WebP", 400);
  }

  await getProduct(id);

  let webp: Buffer;
  try {
    webp = await sharp(file.bytes, { failOn: "error", limitInputPixels: 40_000_000 })
      .rotate()
      .resize({ width: 1200, height: 1200, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 80 })
      .toBuffer();
  } catch {
    throw new AppError("Não consegui ler essa foto. Use JPG, PNG ou WebP", 400);
  }

  let url: string;
  try {
    const blob = await put(`products/${id}/${Date.now()}.webp`, webp, {
      access: "public",
      contentType: "image/webp",
      addRandomSuffix: false,
    });
    url = blob.url;
  } catch (error) {
    console.error(error);
    throw new AppError("Não consegui guardar a foto", 502);
  }

  const updated = await prisma.product.update({
    where: { id },
    data: { imageUrl: url },
  });
  invalidateCatalogStamp();
  return updated;
}

export async function clearProductImage(id: string) {
  await getProduct(id);
  const updated = await prisma.product.update({
    where: { id },
    data: { imageUrl: null },
  });
  invalidateCatalogStamp();
  return updated;
}
