import { createRequire } from "node:module";

const require = createRequire(new URL("../package.json", import.meta.url));
const { Client } = require("pg");

const databaseId = "db_t90ogykr5m5iwte95465015h";

function redact(value) {
  return String(value)
    .replace(/postgres(?:ql)?:\/\/\S+/gi, "postgresql://***")
    .replace(/Bearer\s+\S+/gi, "Bearer ***");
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
    body: { name: "store-suppliers" },
  });
  const connection = created.data || {};
  const url =
    connection.endpoints?.direct?.connectionString ||
    connection.endpoints?.pooled?.connectionString ||
    connection.connectionString;
  const client = new Client({ connectionString: url, connectionTimeoutMillis: 30000 });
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

const merges = [
  ["MARCEL JYRAIA", "MARCEL JIRAYA"],
  ["MARCELO", "MARCEL JIRAYA"],
  ["SPANI ATAADISTA", "SPANI ATACADISTA"],
  ["MERCADAO ATACADIST", "MERCADAO ATACADISTA"],
  ["MERCADAO ATACDISTA", "MERCADAO ATACADISTA"],
];

async function listNames(client) {
  const rows = await client.query(`
    SELECT 'produto' AS origem, TRIM("supplierName") AS supplier, COUNT(*)::int AS total
    FROM "Product"
    WHERE "supplierName" IS NOT NULL AND TRIM("supplierName") <> ''
    GROUP BY TRIM("supplierName")
    UNION ALL
    SELECT 'pedido', TRIM("supplierName"), COUNT(*)::int
    FROM "PurchaseOrder"
    WHERE "supplierName" IS NOT NULL AND TRIM("supplierName") <> ''
    GROUP BY TRIM("supplierName")
    ORDER BY 2, 1
  `);
  for (const row of rows.rows) {
    console.log(`${row.origem}\t${row.total}\t${row.supplier}`);
  }
  console.log(`nomes ${rows.rowCount}`);
}

async function mergeNames(client) {
  await client.query("BEGIN");
  try {
    for (const [from, to] of merges) {
      const products = await client.query(
        `UPDATE "Product"
         SET "supplierName" = $2, "updatedAt" = NOW()
         WHERE TRIM("supplierName") = $1`,
        [from, to],
      );
      const orders = await client.query(
        `UPDATE "PurchaseOrder"
         SET "supplierName" = $2
         WHERE TRIM("supplierName") = $1`,
        [from, to],
      );
      const expenses = await client.query(
        `UPDATE "Expense"
         SET description = $2, "updatedAt" = NOW()
         WHERE description = $1`,
        [`Pedido ${from}`, `Pedido ${to}`],
      );
      console.log(
        `${from} -> ${to}: ${products.rowCount} produtos, ${orders.rowCount} pedidos, ${expenses.rowCount} despesas`,
      );
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}

async function main() {
  if (!process.env.PRISMA_SERVICE_TOKEN) {
    console.log("Falta PRISMA_SERVICE_TOKEN");
    process.exitCode = 1;
    return;
  }

  await withConnection(async (client) => {
    if (process.env.MODE === "merge") {
      await mergeNames(client);
    }
    await listNames(client);
  });
}

main().catch((error) => {
  console.error(redact(error?.stack || error?.message || error));
  process.exitCode = 1;
});
