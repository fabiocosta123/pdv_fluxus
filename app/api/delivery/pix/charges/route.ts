import { NextResponse } from "next/server";
import { fail } from "@/lib/http";
import { readSignedJson } from "@/modules/integration-delivery/auth";
import { createAppPixCharge } from "@/modules/integration-delivery/pix";

/** POST /api/delivery/pix/charges — MyCredit PIX for APP (HMAC). */
export async function POST(request: Request) {
  try {
    const { body } = await readSignedJson(request);
    const idempotencyKey = request.headers.get("idempotency-key");
    const charge = await createAppPixCharge(body, idempotencyKey);
    return NextResponse.json(charge, { status: 201 });
  } catch (error) {
    return fail(error);
  }
}
