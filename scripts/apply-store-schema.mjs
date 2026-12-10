import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(new URL("../package.json", import.meta.url));
const { Client } = require("pg");

const databaseId = "db_t90ogykr5m5iwte95465015h";
const root = dirname(dirname(fileURLToPath(import.meta.url)));
const migrations = [
  "20261204140000_add_purchase_order",
  "20261204153000_partial_pay_recurrence_sale_price",
  "20261204162000_purchase_order_received",
  "20261204170000_promotions_and_sale_discount",
  "20261207140000_delivery_orders",
  "20261207160000_delivery_fee_and_note",
  "20261210120000_delivery_app_orders",
  "20261210160000_delivery_out_for_delivery",
  "20261210190000_product_image_url",
];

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
    body: { name: "store-schema" },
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

async function main() {
  if (!process.env.PRISMA_SERVICE_TOKEN) {
    console.log("Falta PRISMA_SERVICE_TOKEN");
    process.exitCode = 1;
    return;
  }

  await withConnection(async (client) => {
    await client.query("BEGIN");
    try {
      for (const name of migrations) {
        const sql = readFileSync(join(root, "prisma", "migrations", name, "migration.sql"));
        const checksum = createHash("sha256").update(sql).digest("hex");
        const existing = await client.query(
          'SELECT 1 FROM "_prisma_migrations" WHERE migration_name = $1 AND finished_at IS NOT NULL',
          [name],
        );
        if (existing.rowCount) {
          console.log(`já aplicada ${name}`);
          continue;
        }
        await client.query(sql.toString("utf8"));
        await client.query(
          `INSERT INTO "_prisma_migrations"
            (id, checksum, finished_at, migration_name, logs, rolled_back_at, started_at, applied_steps_count)
           VALUES (gen_random_uuid()::text, $1, NOW(), $2, NULL, NULL, NOW(), 1)`,
          [checksum, name],
        );
        console.log(`aplicada ${name}`);
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
  });
}

main().catch((error) => {
  console.error(redact(error?.stack || error?.message || error));
  process.exitCode = 1;
});
