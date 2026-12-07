import { NextResponse } from "next/server";
import { fail, readJson } from "@/lib/http";
import { allow } from "@/lib/session";
import { createDeliveryOrder, listDeliveryOrders } from "@/modules/delivery/service";

const STATUSES = new Set(["ABERTO", "PAGO", "ENTREGUE", "CANCELADO"]);

export async function GET(request: Request) {
  try {
    await allow(request, "pos");
    const status = new URL(request.url).searchParams.get("status");
    if (status && !STATUSES.has(status)) {
      return NextResponse.json({ error: "Situação inválida" }, { status: 400 });
    }
    return NextResponse.json(
      await listDeliveryOrders(
        status ? (status as "ABERTO" | "PAGO" | "ENTREGUE" | "CANCELADO") : undefined,
      ),
    );
  } catch (error) {
    return fail(error);
  }
}

export async function POST(request: Request) {
  try {
    await allow(request, "pos");
    const body = await readJson(request);
    return NextResponse.json(await createDeliveryOrder(body), { status: 201 });
  } catch (error) {
    return fail(error);
  }
}
