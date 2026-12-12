import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(new URL("../package.json", import.meta.url));
const { Client } = require("pg");

const projectId = "icy-tooth-60717071";
const root = dirname(dirname(fileURLToPath(import.meta.url)));
const migrations = [
  "20261210120000_delivery_app_orders",
  "20261210160000_delivery_out_for_delivery",
  "20261210190000_product_image_url",
];

function redact(value) {
  return String(value)
    .replace(/postgres(?:ql)?:\/\/\S+/gi, "postgresql://***")
    .replace(/Bearer\s+\S+/gi, "Bearer ***");
}

async function neonRequest(path) {
  const response = await fetch(`https://console.neon.tech/api/v2${path}`, {
    headers: {
      Authorization: `Bearer ${process.env.NEON_API_KEY}`,
      Accept: "application/json",
    },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(`Neon ${response.status}: ${body.message || response.statusText}`);
  }
  return body;
}

async function main() {
  if (!process.env.NEON_API_KEY) {
    console.log("Falta NEON_API_KEY");
    process.exitCode = 1;
    return;
  }

  const branches = (await neonRequest(`/projects/${projectId}/branches`)).branches || [];
  const production = branches.find((branch) => branch.name === "production");
  if (!production) throw new Error("Branch production não encontrada");

  const uri = await neonRequest(
    `/projects/${projectId}/connection_uri?branch_id=${production.id}&database_name=neondb&role_name=neondb_owner&pooled=false`,
  );
  const client = new Client({
    connectionString: uri.uri || uri.connection_uri,
    connectionTimeoutMillis: 30000,
  });
  await client.connect();
  try {
    await client.query("BEGIN");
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
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(redact(error?.stack || error?.message || error));
  process.exitCode = 1;
});
