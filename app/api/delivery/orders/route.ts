import { NextResponse } from "next/server";
import { fail } from "@/lib/http";
import { readSignedJson } from "@/modules/integration-delivery/auth";
import { createAppDeliveryOrder } from "@/modules/integration-delivery/orders";

/** POST /api/delivery/orders — create APP Delivery card (HMAC, no Sale). */
export async function POST(request: Request) {
  try {
    const { body } = await readSignedJson(request);
    const idempotencyKey = request.headers.get("idempotency-key");
    const order = await createAppDeliveryOrder(body, idempotencyKey);
    return NextResponse.json(order, { status: 201 });
  } catch (error) {
    return fail(error);
  }
}
