import { NextResponse } from "next/server";
import { fail } from "@/lib/http";
import { receiveAppOrder } from "@/modules/delivery/integration";
import { assertDeliverySignature } from "@/modules/delivery/signature";
import { AppError } from "@/modules/shared/errors";

export async function POST(request: Request) {
  try {
    const raw = await request.text();
    assertDeliverySignature(request, raw);
    let body: unknown;
    try {
      body = raw ? JSON.parse(raw) : {};
    } catch {
      throw new AppError("Pedido inválido", 400);
    }
    return NextResponse.json(await receiveAppOrder(body), { status: 201 });
  } catch (error) {
    return fail(error);
  }
}
