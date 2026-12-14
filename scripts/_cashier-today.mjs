import { createRequire } from "node:module";

const require = createRequire(new URL("../package.json", import.meta.url));
const { Client } = require("pg");

function reais(cents) {
  return (Number(cents) / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function redact(error) {
  return String(error?.message || error)
    .replace(/postgres(?:ql)?:\/\/\S+/gi, "postgresql://***")
    .replace(/prisma\+\S+/gi, "prisma+***");
}

const token = process.env.PRISMA_SERVICE_TOKEN?.trim();
if (!token) {
  console.error("A leitura da loja não está autorizada neste ambiente.");
  process.exit(1);
}

async function prismaRequest(path, options = {}) {
  const response = await fetch(`https://api.prisma.io${path}`, {
    method: options.method || "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const text = await response.text();
  let body = {};
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = {};
    }
  }
  if (!response.ok) {
    throw new Error(`Prisma ${response.status}`);
  }
  return body;
}

async function openStoreUrl() {
  const created = await prismaRequest("/v1/databases/db_t90ogykr5m5iwte95465015h/connections", {
    method: "POST",
    body: { name: "cashier-read" },
  });
  const connection = created.data || {};
  const urls = [
    connection.endpoints?.direct?.connectionString,
    connection.endpoints?.pooled?.connectionString,
    connection.connectionString,
  ].filter((url) => typeof url === "string" && (url.startsWith("postgres://") || url.startsWith("postgresql://")));
  if (!connection.id || urls.length === 0) throw new Error("A loja não abriu uma conexão de leitura");
  return { id: connection.id, url: urls[0] };
}

const sql = `
WITH open_session AS (
  SELECT id, "openingValue", "openedAt"
  FROM "CashierSession"
  WHERE status = 'OPEN'
  ORDER BY "openedAt" DESC
  LIMIT 1
),
day AS (
  SELECT
    (date_trunc('day', now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo') AS start_at,
    ((date_trunc('day', now() AT TIME ZONE 'America/Sao_Paulo') + interval '1 day') AT TIME ZONE 'America/Sao_Paulo') AS end_at
)
SELECT json_build_object(
  'session', (SELECT json_build_object('id', id, 'opening', "openingValue", 'openedAt', "openedAt") FROM open_session),
  'salePayments', (
    SELECT coalesce(json_agg(row_to_json(t)), '[]'::json) FROM (
      SELECT p.method, count(*)::int AS n, sum(p.value)::int AS total
      FROM "Payment" p
      JOIN "Sale" s ON s.id = p."saleId"
      JOIN open_session o ON s."cashierSessionId" = o.id
      WHERE s.status = 'COMPLETED'
      GROUP BY p.method
      ORDER BY p.method
    ) t
  ),
  'pixSales', (
    SELECT coalesce(json_agg(row_to_json(t)), '[]'::json) FROM (
      SELECT to_char(s."createdAt" AT TIME ZONE 'America/Sao_Paulo', 'HH24:MI') AS at,
             s.total, p.value AS pix
      FROM "Payment" p
      JOIN "Sale" s ON s.id = p."saleId"
      JOIN open_session o ON s."cashierSessionId" = o.id
      WHERE s.status = 'COMPLETED' AND p.method = 'PIX'
      ORDER BY s."createdAt"
    ) t
  ),
  'ledger', (
    SELECT coalesce(json_agg(row_to_json(t)), '[]'::json) FROM (
      SELECT e.type, e.method, e.amount, e.interest, e.discount, e.note,
             c.name,
             to_char(e."createdAt" AT TIME ZONE 'America/Sao_Paulo', 'HH24:MI') AS at
      FROM "CustomerLedgerEntry" e
      JOIN "Customer" c ON c.id = e."customerId"
      JOIN open_session o ON e."cashierSessionId" = o.id
      ORDER BY e."createdAt"
    ) t
  ),
  'expensePayments', (
    SELECT coalesce(json_agg(row_to_json(t)), '[]'::json) FROM (
      SELECT e.description, ep.method, ep.amount,
             to_char(ep."paidAt" AT TIME ZONE 'America/Sao_Paulo', 'HH24:MI') AS at,
             e."cashierSessionId" IS NOT NULL AS linked_to_cashier
      FROM "ExpensePayment" ep
      JOIN "Expense" e ON e.id = ep."expenseId"
      CROSS JOIN day d
      WHERE ep."paidAt" >= d.start_at AND ep."paidAt" < d.end_at
      ORDER BY ep."paidAt"
    ) t
  ),
  'movements', (
    SELECT coalesce(json_agg(row_to_json(t)), '[]'::json) FROM (
      SELECT m.type, m.amount, m.note,
             to_char(m."createdAt" AT TIME ZONE 'America/Sao_Paulo', 'HH24:MI') AS at
      FROM "CashMovement" m
      JOIN open_session o ON m."sessionId" = o.id
      ORDER BY m."createdAt"
    ) t
  )
) AS report
`;

let connectionId = "";
let client = null;
try {
  const opened = await openStoreUrl();
  connectionId = opened.id;
  await new Promise((resolve) => setTimeout(resolve, 3000));
  client = new Client({ connectionString: opened.url, connectionTimeoutMillis: 30000 });
  await client.connect();
  const result = await client.query(sql);
  const report = result.rows[0]?.report;
  const salePix = (report.salePayments || []).find((row) => row.method === "PIX")?.total ?? 0;
  const ledgerPix = (report.ledger || [])
    .filter((row) => row.type === "PAYMENT" && row.method === "PIX")
    .reduce((sum, row) => sum + row.amount + row.interest - row.discount, 0);
  console.log(JSON.stringify({
    sessionOpenedAt: report.session?.openedAt ?? null,
    opening: reais(report.session?.opening ?? 0),
    salePayments: (report.salePayments || []).map((row) => ({ ...row, total: reais(row.total) })),
    pixSales: (report.pixSales || []).map((row) => ({ at: row.at, total: reais(row.total), pix: reais(row.pix) })),
    ledger: (report.ledger || []).map((row) => ({
      at: row.at,
      type: row.type,
      method: row.method,
      name: row.name,
      note: row.note,
      amount: reais(row.amount),
      interest: reais(row.interest),
      discount: reais(row.discount),
    })),
    expensePayments: (report.expensePayments || []).map((row) => ({
      at: row.at,
      description: row.description,
      method: row.method,
      amount: reais(row.amount),
      linkedToCashier: row.linked_to_cashier,
    })),
    movements: (report.movements || []).map((row) => ({
      at: row.at,
      type: row.type,
      amount: reais(row.amount),
      note: row.note,
    })),
    cashierPixFromSales: reais(salePix),
    cashierPixFromReceivables: reais(ledgerPix),
    cashierPixShown: reais(salePix + ledgerPix),
  }, null, 2));
} catch (error) {
  console.error(redact(error));
  process.exitCode = 1;
} finally {
  await client?.end().catch(() => {});
  if (connectionId) {
    await prismaRequest(`/v1/connections/${connectionId}`, { method: "DELETE" }).catch(() => {});
  }
}
