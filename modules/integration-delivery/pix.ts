import { prisma } from "@/lib/prisma";
import { createPixCharge, getPixStatus } from "@/modules/pix/service";
import { AppError } from "@/modules/shared/errors";
import { parse } from "@/modules/shared/validation";
import { createAppPixChargeSchema } from "./schema";

function toIsoExpiry(value: string | null | undefined): string {
  if (value) {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return new Date(parsed).toISOString();
    // MyCredit sometimes returns display strings; keep a stable ISO fallback.
  }
  return new Date(Date.now() + 30 * 60 * 1000).toISOString();
}

function chargeResponse(row: {
  copyPaste: string;
  expiresAt: Date | null;
  providerRef: string;
}) {
  return {
    copyPaste: row.copyPaste,
    qrPayload: row.copyPaste,
    expiresAt: row.expiresAt ? row.expiresAt.toISOString() : toIsoExpiry(null),
    providerRef: row.providerRef,
  };
}

export async function createAppPixCharge(input: unknown, idempotencyKey?: string | null) {
  const data = parse(createAppPixChargeSchema, input);
  const expectedKey = `pix:${data.externalOrderId}`;
  if (idempotencyKey?.trim() && idempotencyKey.trim() !== expectedKey && idempotencyKey.trim() !== data.externalOrderId) {
    throw new AppError("Idempotency-Key inválida para cobrança PIX", 400);
  }

  const existing = await prisma.deliveryPixCharge.findUnique({
    where: { externalOrderId: data.externalOrderId },
  });
  if (existing) return chargeResponse(existing);

  const charge = await createPixCharge({
    amount: data.amountCents,
    customerName: data.customerName,
  });

  const expiresAt = charge.expiresAt ? new Date(toIsoExpiry(charge.expiresAt)) : new Date(toIsoExpiry(null));
  const row = await prisma.deliveryPixCharge.create({
    data: {
      externalOrderId: data.externalOrderId,
      providerRef: charge.id,
      amountCents: data.amountCents,
      copyPaste: charge.payload,
      expiresAt,
      status: "pending",
    },
  });

  return chargeResponse(row);
}

export async function getAppPixChargeStatus(externalOrderId: string) {
  const id = decodeURIComponent(externalOrderId).trim();
  if (!id) throw new AppError("externalOrderId inválido", 400);

  const row = await prisma.deliveryPixCharge.findUnique({ where: { externalOrderId: id } });
  if (!row) throw new AppError("Cobrança PIX não encontrada", 404);

  if (row.status === "paid") {
    return { paid: true as const, status: "paid" };
  }

  const remote = await getPixStatus(row.providerRef);
  if (remote.paid) {
    await prisma.deliveryPixCharge.update({
      where: { id: row.id },
      data: { status: "paid" },
    });
    return { paid: true as const, status: "paid" };
  }

  return { paid: false as const, status: "pending" };
}
