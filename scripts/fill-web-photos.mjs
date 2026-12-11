import { readFileSync, writeFileSync } from "node:fs";

const sourcePath = process.argv[2];
const outputPath = process.argv[3];
if (!sourcePath || !outputPath) {
  console.log("informe a lista e o arquivo de saida");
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

const generic = new Set([
  "agua", "mineral", "leite", "branco", "branca", "preto", "preta", "integral",
  "tradicional", "sabor", "pacote", "unidade", "mini", "extra", "grande", "natural",
  "lata", "fardo", "caixa", "garrafa", "com", "sem", "gas", "pet", "light", "zero",
  "diet", "plus", "super", "medio", "pequeno", "fresco", "fresca",
]);

function sizeOf(value) {
  const match = fold(value).match(/(\d+)\s*(ml|kg|lt|un|g)\b/);
  return match ? `${match[1]}${match[2] === "lt" ? "l" : match[2]}` : "";
}

async function searchOnce(query) {
  const page = await fetch(`https://duckduckgo.com/?q=${encodeURIComponent(query)}&iax=images&ia=images`, {
    headers: { ...browserHeaders, Accept: "text/html", "x-vqd-accept": "1" },
    signal: AbortSignal.timeout(20000),
  });
  const html = await page.text();
  const headerToken = page.headers.get("x-vqd-4") || "";
  const htmlToken = (html.match(/vqd=["']([^"']+)["']/) || html.match(/vqd=([\d-]+)/) || [])[1] || "";
  const token = headerToken || htmlToken;
  if (!token) return null;
  const images = await fetch(
    `https://duckduckgo.com/i.js?l=br-pt&o=json&q=${encodeURIComponent(query)}&vqd=${encodeURIComponent(token)}`,
    {
      headers: { ...browserHeaders, Accept: "application/json", Referer: "https://duckduckgo.com/", "x-vqd-accept": "1" },
      signal: AbortSignal.timeout(20000),
    },
  );
  if (images.status !== 200) return null;
  const body = await images.json();
  const results = Array.isArray(body.results) ? body.results : [];
  if (!results.length) return [];
  return results
    .filter((item) => typeof item.image === "string" && item.image.startsWith("https://") && Number(item.width) >= 200 && Number(item.height) >= 200)
    .slice(0, 8);
}

async function searchImages(name) {
  const query = String(name || "").replace(/\s+/g, " ").trim();
  return searchOnce(query);
}

const products = readFileSync(sourcePath, "utf8")
  .split(/\r?\n/)
  .map((line) => {
    const tab = line.indexOf("\t");
    if (tab < 1) return null;
    return { id: line.slice(0, tab).trim(), name: line.slice(tab + 1).trim() };
  })
  .filter((item) => item?.id && item.name);

let updates = [];
try {
  const saved = JSON.parse(readFileSync(outputPath, "utf8"));
  if (Array.isArray(saved)) updates = saved.filter((item) => item?.id && String(item.sourceUrl || "").startsWith("https://"));
} catch {
  updates = [];
}
const done = new Set(updates.map((item) => item.id));
const pending = products.filter((product) => !done.has(product.id));
let missed = 0;
let blocked = 0;
let index = 0;
for (const product of pending) {
  index += 1;
  try {
    let results = await searchImages(product.name);
    if (results === null) {
      console.log(`espera 3min ${product.name}`);
      await sleep(180000);
      const retry = await searchOnce(String(product.name || "").replace(/\s+/g, " ").trim());
      if (retry === null) {
        blocked += 1;
        console.log(`bloqueada ${product.name}`);
        if (blocked >= 2) {
          console.log("busca bloqueada, parando para continuar depois");
          break;
        }
        continue;
      }
      results = retry;
    }
    blocked = 0;
    const normalized = fold(product.name).replace(/\bs\/\s*/g, "sem ").replace(/\bc\/\s*/g, "com ");
    const tokens = normalized.split(/[^a-z0-9]+/).filter((token) => token.length >= 4 && !generic.has(token));
    const wantedSize = sizeOf(normalized);
    const wantsSemGas = normalized.includes("sem gas");
    const wantsComGas = !wantsSemGas && normalized.includes("com gas");
    const ranked = results
      .map((item) => {
        const title = fold(item.title || "").replace(/\bs\/\s*/g, "sem ").replace(/\bc\/\s*/g, "com ");
        if (wantsSemGas && title.includes("com gas")) return { item, score: 0 };
        if (wantsComGas && title.includes("sem gas")) return { item, score: 0 };
        const matched = tokens.filter((token) => title.includes(token)).length;
        const size = wantedSize && sizeOf(title) === wantedSize ? 2 : 0;
        const gas = (wantsSemGas && title.includes("sem gas")) || (wantsComGas && title.includes("com gas")) ? 2 : 0;
        return { item, score: matched * 3 + size + gas };
      })
      .filter((item) => item.score >= 3)
      .sort((a, b) => b.score - a.score);
    const chosen = ranked[0]?.item;
    if (!chosen) {
      missed += 1;
      console.log(`sem foto ${product.name}`);
    } else {
      updates.push({ id: product.id, sourceUrl: chosen.image });
      console.log(`foto ${product.name}`);
      if (updates.length % 25 === 0) console.log(`andamento ${updates.length}`);
    }
  } catch (error) {
    missed += 1;
    console.log(`falha ${product.name}: ${String(error?.message || error).replace(/vercel_blob_\S+/g, "***")}`);
  }
  writeFileSync(outputPath, JSON.stringify(updates));
  await sleep(20000);
}

writeFileSync(outputPath, JSON.stringify(updates));
console.log(`prontas ${updates.length}, sem foto ${missed}, de ${products.length}`);
