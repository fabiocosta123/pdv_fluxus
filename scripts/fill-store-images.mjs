import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { put } from "@vercel/blob";
import sharp from "sharp";

const require = createRequire(new URL("../package.json", import.meta.url));
const { Client } = require("pg");

const databaseId = "db_t90ogykr5m5iwte95465015h";
const root = dirname(dirname(fileURLToPath(import.meta.url)));
const migrationName = "20261210190000_product_image_url";
const userAgent = "MiniMercadoDaju/1.0 (catalogo de loja)";

const generic = new Set([
  "com", "sem", "para", "tipo", "sabor", "tamanho", "grande", "medio", "pequeno",
  "unidade", "pacote", "caixa", "fardo", "garrafa", "lata", "sache", "pote", "bandeja",
  "tradicional", "integral", "desnatado", "semidesnatado", "light", "diet", "zero", "natural",
  "branco", "branca", "preto", "preta", "verde", "amarela", "rosa",
  "leite", "agua", "sal", "feijao", "arroz", "acucar", "cafe", "oleo", "farinha",
  "macarrao", "refrigerante", "suco", "cerveja", "iogurte", "manteiga", "queijo",
  "presunto", "pao", "molho", "tempero", "biscoito", "bolacha", "sabao", "sabonete",
  "detergente", "amaciante", "papel", "shampoo", "creme", "achocolatado", "refeicao",
  "salgado", "salgados", "alcool", "gel", "mineral", "integ",
]);

const variants = new Set([
  "zero", "diet", "light", "melancia", "limao", "laranja", "uva", "abacaxi",
  "morango", "chocolate", "guarana", "menta", "pessego", "maracuja", "caju",
  "goiaba", "manga", "coco", "baunilha", "tutti", "gas", "sab",
]);

function redact(value) {
  return String(value)
    .replace(/postgres(?:ql)?:\/\/\S+/gi, "postgresql://***")
    .replace(/Bearer\s+\S+/gi, "Bearer ***")
    .replace(/vercel_blob_\S+/gi, "***");
}

function fold(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();
}

function distinctive(value) {
  return fold(value)
    .replace(/\b\d+([.,]\d+)?\s*(ml|l|lt|g|kg|mg|un|cm|mm)\b/g, " ")
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 2 && !generic.has(token) && !/^\d+$/.test(token));
}

function canonicalSizes(value) {
  const found = [];
  for (const match of fold(value).matchAll(/(\d+(?:[.,]\d+)?)\s*(ml|l|lt|g|kg|k)\b/g)) {
    let amount = Number(match[1].replace(",", "."));
    const unit = match[2];
    if (!Number.isFinite(amount)) continue;
    if (unit === "l" || unit === "lt") amount = Math.round(amount * 1000);
    if (unit === "kg" || unit === "k") amount = Math.round(amount * 1000);
    const normalized = unit === "l" || unit === "lt" ? "ml" : unit === "kg" || unit === "k" ? "g" : unit;
    found.push(`${amount}${normalized}`);
  }
  return found;
}

function nameMatches(productName, candidateName, brands) {
  const wanted = distinctive(productName);
  if (wanted.length === 0) return false;
  const candidateTokens = distinctive(candidateName);
  const hay = new Set(candidateTokens);
  if (!wanted.every((token) => hay.has(token))) return false;
  if (candidateTokens.some((token) => !wanted.includes(token))) return false;
  const wantedSizes = canonicalSizes(productName);
  const seenSizes = new Set(canonicalSizes(candidateName));
  if (wantedSizes.length === 0 ? seenSizes.size > 0 : !wantedSizes.every((size) => seenSizes.has(size))) {
    return false;
  }
  const queryWords = new Set(fold(productName).split(/[^a-z0-9]+/));
  const candidateWords = new Set(fold(`${candidateName || ""} ${brands || ""}`).split(/[^a-z0-9]+/));
  for (const word of variants) {
    if (candidateWords.has(word) && !queryWords.has(word)) return false;
  }
  return true;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function readJson(url) {
  const response = await fetch(url, {
    headers: { "User-Agent": userAgent, Accept: "application/json" },
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) return null;
  const type = response.headers.get("content-type") || "";
  if (!type.includes("json")) return null;
  return response.json();
}

function photoOf(record) {
  const url = record?.image_front_url || record?.image_url;
  if (typeof url !== "string" || !url.startsWith("https://")) return null;
  return {
    url,
    name: record.product_name || record.product_name_pt || "",
    brands: Array.isArray(record.brands) ? record.brands.join(" ") : record.brands || "",
  };
}

async function findByBluesoft(code) {
  try {
    const digits = String(code || "").replace(/\D/g, "");
    if (![12, 13, 14].includes(digits.length)) return null;
    const url = `https://cdn-cosmos.bluesoft.com.br/products/${digits}`;
    const response = await fetch(url, {
      headers: { ...browserHeaders, Accept: "image/*" },
      signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) return null;
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length < 8000 || bytes[0] === 0x3c) return null;
    return { url, fallbacks: [], name: "", brands: "" };
  } catch {
    return null;
  }
}

async function findByBarcode(code) {
  try {
    const digits = String(code || "").replace(/\D/g, "");
    if (![8, 12, 13, 14].includes(digits.length)) return null;
    const body = await readJson(
      `https://world.openfoodfacts.org/api/v2/product/${digits}.json?fields=code,product_name,brands,image_front_url,image_url`,
    );
    if (!body || body.status === 0) return null;
    return photoOf(body.product || body);
  } catch {
    return null;
  }
}

const browserHeaders = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
  "Accept-Language": "pt-BR,pt;q=0.9",
};

async function findOnWeb(name) {
  const query = String(name || "").replace(/\s+/g, " ").trim();
  if (query.length < 3) return null;
  try {
    const page = await fetch(`https://duckduckgo.com/?q=${encodeURIComponent(query)}&iax=images&ia=images`, {
      headers: { ...browserHeaders, Accept: "text/html" },
      signal: AbortSignal.timeout(20000),
    });
    const html = await page.text();
    const token = html.match(/vqd=["']([^"']+)["']/) || html.match(/vqd=([\d-]+)/);
    if (!token) return null;
    const images = await fetch(
      `https://duckduckgo.com/i.js?l=br-pt&o=json&q=${encodeURIComponent(query)}&vqd=${encodeURIComponent(token[1])}`,
      {
        headers: { ...browserHeaders, Accept: "application/json", Referer: "https://duckduckgo.com/" },
        signal: AbortSignal.timeout(20000),
      },
    );
    if (!images.ok) return null;
    const body = await images.json();
    const results = (Array.isArray(body.results) ? body.results : []).filter((item) => {
      return typeof item.image === "string"
        && item.image.startsWith("https://")
        && Number(item.width) >= 200
        && Number(item.height) >= 200;
    });
    const tokens = distinctive(query).filter((item) => item.length >= 4);
    const titled = tokens.length
      ? results.filter((item) => tokens.some((token) => fold(item.title || "").includes(token)))
      : results;
    const chosen = titled[0];
    if (!chosen) return null;
    const urls = (titled.length ? titled : results).slice(0, 4).map((item) => item.image);
    return { url: chosen.image, fallbacks: urls.slice(1), name: chosen.title || query, brands: "" };
  } catch {
    return null;
  }
}

async function findByName(name) {
  try {
    return await searchByName(name);
  } catch {
    return null;
  }
}

async function searchByName(name) {
  const query = String(name || "").replace(/\s+/g, " ").trim();
  if (query.length < 3) return null;
  const words = distinctive(query).join(" ");
  const attempts = words && words !== fold(query) ? [query, words] : [query];
  for (const attempt of attempts) {
    const body = await readJson(
      `https://search.openfoodfacts.org/search?q=${encodeURIComponent(attempt)}&page_size=8&fields=code,product_name,brands,image_front_url,image_url`,
    );
    const hits = Array.isArray(body?.hits) ? body.hits : [];
    for (const hit of hits) {
      const photo = photoOf(hit);
      if (!photo) continue;
      if (!nameMatches(query, photo.name, photo.brands)) continue;
      return photo;
    }
  }
  return null;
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

async function prismaRequest(path, options = {}) {
  const response = await fetch(`https://api.prisma.io${path}`, {
    method: options.method || "GET",
    headers: {
      Authorization: `Bearer ${process.env.PRISMA_SERVICE_TOKEN}`,
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(`Prisma ${response.status}: ${body.error?.message || body.message || response.statusText}`);
  }
  return body;
}

async function withConnection(run) {
  const created = await prismaRequest(`/v1/databases/${databaseId}/connections`, {
    method: "POST",
    body: { name: "store-images" },
  });
  const connection = created.data || {};
  const url =
    connection.endpoints?.direct?.connectionString ||
    connection.endpoints?.pooled?.connectionString ||
    connection.connectionString;
  const client = new Client({ connectionString: url, connectionTimeoutMillis: 30000, keepAlive: true });
  try {
    await client.connect();
    return await run(client);
  } finally {
    await client.end().catch(() => {});
    if (connection.id) {
      await prismaRequest(`/v1/connections/${connection.id}`, { method: "DELETE" }).catch(() => {});
    }
  }
}

async function ensureColumn(client) {
  await client.query('ALTER TABLE "Product" ADD COLUMN IF NOT EXISTS "imageUrl" TEXT');
  const sql = readFileSync(join(root, "prisma", "migrations", migrationName, "migration.sql"));
  const checksum = createHash("sha256").update(sql).digest("hex");
  const existing = await client.query(
    'SELECT 1 FROM "_prisma_migrations" WHERE migration_name = $1 AND finished_at IS NOT NULL',
    [migrationName],
  );
  if (existing.rowCount) return;
  await client.query(
    `INSERT INTO "_prisma_migrations"
      (id, checksum, finished_at, migration_name, logs, rolled_back_at, started_at, applied_steps_count)
     VALUES (gen_random_uuid()::text, $1, NOW(), $2, NULL, NULL, NOW(), 1)`,
    [checksum, migrationName],
  );
}

async function main() {
  if (!process.env.PRISMA_SERVICE_TOKEN) {
    console.log("Falta PRISMA_SERVICE_TOKEN");
    process.exitCode = 1;
    return;
  }
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    console.log("Falta o token das imagens do minimercado");
    process.exitCode = 1;
    return;
  }

  const counts = { codigo: 0, nome: 0, web: 0, sem: 0, falha: 0 };
  await withConnection(async (client) => {
    await ensureColumn(client);
    if (process.env.APPLY_FILE) {
      const updates = JSON.parse(readFileSync(join(root, process.env.APPLY_FILE), "utf8"));
      let saved = 0;
      let missed = 0;
      for (const item of updates) {
        if (!item?.id) continue;
        let imageUrl = typeof item.imageUrl === "string" && item.imageUrl.startsWith("https://") ? item.imageUrl : "";
        if (!imageUrl && typeof item.file === "string" && item.file && !item.file.includes("..")) {
          try {
            const bytes = readFileSync(join(root, item.file));
            const webp = await sharp(bytes, { failOn: "error", limitInputPixels: 40_000_000 })
              .rotate()
              .resize({ width: 1200, height: 1200, fit: "inside", withoutEnlargement: true })
              .webp({ quality: 80 })
              .toBuffer();
            const blob = await put(`products/${item.id}/${Date.now()}.webp`, webp, {
              access: "public",
              contentType: "image/webp",
              addRandomSuffix: false,
            });
            imageUrl = blob.url;
          } catch {
            missed += 1;
            continue;
          }
        }
        if (!imageUrl && typeof item.sourceUrl === "string" && item.sourceUrl.startsWith("https://")) {
          const webp = await downloadPhoto(item.sourceUrl);
          if (!webp) {
            missed += 1;
            continue;
          }
          const blob = await put(`products/${item.id}/${Date.now()}.webp`, webp, {
            access: "public",
            contentType: "image/webp",
            addRandomSuffix: false,
          });
          imageUrl = blob.url;
        }
        if (!imageUrl) continue;
        const replace = item.replace === true;
        const result = await client.query(
          `UPDATE "Product" SET "imageUrl" = $1, "updatedAt" = NOW()
           WHERE id = $2 ${replace ? "" : `AND ("imageUrl" IS NULL OR btrim("imageUrl") = '')`}`,
          [imageUrl, item.id],
        );
        saved += result.rowCount;
        if (saved % 25 === 0) console.log(`andamento ${saved}`);
      }
      console.log(`gravadas ${saved}, sem foto ${missed}`);
      return;
    }
    if (process.env.LIST_ALL === "1") {
      const all = await client.query(
        `SELECT id, name,
                ("imageUrl" IS NOT NULL AND btrim("imageUrl") <> '') AS "hasPhoto"
         FROM "Product"
         ORDER BY name`,
      );
      console.log(`produtos: ${all.rowCount}`);
      for (const product of all.rows) {
        const name = String(product.name || "").replace(/\s+/g, " ").trim();
        console.log(`${product.id}\t${name}\t${product.hasPhoto ? "1" : "0"}`);
      }
      return;
    }
    const products = await client.query(
      `SELECT id, name, "barCode" AS barcode
       FROM "Product"
       WHERE "imageUrl" IS NULL OR btrim("imageUrl") = ''
       ORDER BY name`,
    );
    console.log(`produtos sem foto: ${products.rowCount}`);
    if (process.env.LIST_ONLY === "1") {
      for (const product of products.rows) {
        console.log(`${product.id}\t${String(product.name || "").replace(/\s+/g, " ").trim()}`);
      }
      return;
    }
    let index = 0;
    for (const product of products.rows) {
      index += 1;
      try {
        let source = "codigo";
        let photo = await findByBarcode(product.barcode);
        if (!photo) photo = await findByBluesoft(product.barcode);
        if (!photo) {
          source = "nome";
          photo = await findByName(product.name);
        }
        if (!photo) {
          source = "web";
          photo = await findOnWeb(product.name);
        }
        if (!photo) {
          counts.sem += 1;
          console.log(`sem foto ${product.name}`);
          await sleep(200);
          continue;
        }
        const urls = [photo.url, ...(photo.fallbacks || [])];
        let webp = null;
        for (const url of urls) {
          webp = await downloadPhoto(url);
          if (webp) break;
        }
        if (!webp) {
          counts.sem += 1;
          console.log(`sem foto ${product.name}`);
          await sleep(150);
          continue;
        }
        const blob = await put(`products/${product.id}/${Date.now()}.webp`, webp, {
          access: "public",
          contentType: "image/webp",
          addRandomSuffix: false,
        });
        await client.query(
          'UPDATE "Product" SET "imageUrl" = $1, "updatedAt" = NOW() WHERE id = $2',
          [blob.url, product.id],
        );
        counts[source] += 1;
        if (index % 25 === 0) {
          console.log(`andamento ${index}/${products.rowCount}`);
        }
      } catch (error) {
        counts.falha += 1;
        console.log(`falha ${product.name}: ${redact(error?.message || error)}`);
      }
      await sleep(150);
    }
  });
  console.log(
    `prontas ${counts.codigo + counts.nome + counts.web} (codigo ${counts.codigo}, nome ${counts.nome}, internet ${counts.web}), sem foto ${counts.sem}, falhas ${counts.falha}`,
  );
}

if (process.argv.includes("--check")) {
  const cases = [
    ["Agua Crystal 510ml", "AGUA SAB CRYSTAL MELANCIA C/GAS 510ML", "", false],
    ["Agua Crystal 510ml", "Agua mineral Crystal 510ml", "Crystal", true],
    ["Refrigerante Coca-Cola Lata 350ml", "Coca-Cola", "Coca-Cola", false],
    ["Refrigerante Coca-Cola Lata 350ml", "Coca-Cola 350ml", "Coca-Cola", true],
    ["Refrigerante Coca-Cola Lata 350ml", "Coca-Cola 350ml", "Coke Zero", false],
    ["Refeição Tamanho M", "Prato feito", "", false],
  ];
  for (const [product, candidate, brands, expected] of cases) {
    const got = nameMatches(product, candidate, brands);
    console.log(`${got === expected ? "ok" : "ERRO"} ${product} -> ${candidate}`);
  }
  const crystal = await findByBarcode("7896185310910");
  const byName = await findByName("Agua Crystal 510ml");
  console.log(crystal?.url?.startsWith("https://") ? "codigo-ok" : "codigo-sem");
  console.log(byName ? `nome ${byName.name}` : "nome-sem");
} else {
  main().catch((error) => {
    console.error(redact(error?.stack || error?.message || error));
    process.exitCode = 1;
  });
}
