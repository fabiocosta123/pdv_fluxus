import { readFileSync, writeFileSync } from "node:fs";
import { put } from "@vercel/blob";
import sharp from "sharp";

const sourcePath = process.argv[2];
const outputPath = process.argv[3];
if (!sourcePath || !outputPath) {
  console.log("informe a lista e o arquivo de saida");
  process.exit(1);
}
if (!process.env.BLOB_READ_WRITE_TOKEN) {
  console.log("Falta o token das imagens do minimercado");
  process.exit(1);
}

const browserHeaders = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
  "Accept-Language": "pt-BR,pt;q=0.9",
};

function fold(value) {
  return String(value || "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function searchImages(name) {
  const query = String(name || "").replace(/\s+/g, " ").trim();
  const page = await fetch(`https://duckduckgo.com/?q=${encodeURIComponent(query)}&iax=images&ia=images`, {
    headers: { ...browserHeaders, Accept: "text/html" },
    signal: AbortSignal.timeout(20000),
  });
  const html = await page.text();
  const token = html.match(/vqd=["']([^"']+)["']/) || html.match(/vqd=([\d-]+)/);
  if (!token) return [];
  const images = await fetch(
    `https://duckduckgo.com/i.js?l=br-pt&o=json&q=${encodeURIComponent(query)}&vqd=${encodeURIComponent(token[1])}`,
    {
      headers: { ...browserHeaders, Accept: "application/json", Referer: "https://duckduckgo.com/" },
      signal: AbortSignal.timeout(20000),
    },
  );
  if (!images.ok) return [];
  const body = await images.json();
  return (Array.isArray(body.results) ? body.results : [])
    .filter((item) => typeof item.image === "string" && item.image.startsWith("https://") && Number(item.width) >= 200 && Number(item.height) >= 200)
    .slice(0, 4);
}

async function downloadPhoto(url) {
  try {
    const response = await fetch(url, {
      headers: { ...browserHeaders, Accept: "image/avif,image/webp,image/*,*/*" },
      signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) return null;
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length < 800 || bytes.length > 8 * 1024 * 1024) return null;
    return await sharp(bytes, { failOn: "error", limitInputPixels: 40_000_000 })
      .rotate()
      .resize({ width: 1200, height: 1200, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 80 })
      .toBuffer();
  } catch {
    return null;
  }
}

const products = readFileSync(sourcePath, "utf8")
  .split(/\r?\n/)
  .map((line) => {
    const tab = line.indexOf("\t");
    if (tab < 1) return null;
    return { id: line.slice(0, tab).trim(), name: line.slice(tab + 1).trim() };
  })
  .filter((item) => item?.id && item.name);

const updates = [];
let missed = 0;
let index = 0;
for (const product of products) {
  index += 1;
  try {
    const results = await searchImages(product.name);
    const tokens = fold(product.name).split(/[^a-z0-9]+/).filter((token) => token.length >= 4);
    const titled = tokens.length
      ? results.filter((item) => tokens.some((token) => fold(item.title || "").includes(token)))
      : results;
    const urls = (titled.length ? titled : results).map((item) => item.image);
    let webp = null;
    for (const url of urls) {
      webp = await downloadPhoto(url);
      if (webp) break;
    }
    if (!webp) {
      missed += 1;
      console.log(`sem foto ${product.name}`);
    } else {
      const blob = await put(`products/${product.id}/${Date.now()}.webp`, webp, {
        access: "public",
        contentType: "image/webp",
        addRandomSuffix: false,
      });
      updates.push({ id: product.id, imageUrl: blob.url });
      if (updates.length % 25 === 0) console.log(`andamento ${updates.length}`);
    }
  } catch (error) {
    missed += 1;
    console.log(`falha ${product.name}: ${String(error?.message || error).replace(/vercel_blob_\S+/g, "***")}`);
  }
  await sleep(350);
  if (index % 50 === 0) writeFileSync(outputPath, JSON.stringify(updates));
}

writeFileSync(outputPath, JSON.stringify(updates));
console.log(`prontas ${updates.length}, sem foto ${missed}, de ${products.length}`);
