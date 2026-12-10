import { NextResponse } from "next/server";
import { fail } from "@/lib/http";
import { appPixChargeStatus } from "@/modules/delivery/integration";
import { assertDeliverySignature } from "@/modules/delivery/signature";

type Context = { params: Promise<{ externalOrderId: string }> };

export async function GET(request: Request, context: Context) {
  try {
    assertDeliverySignature(request, "");
    const { externalOrderId } = await context.params;
    return NextResponse.json(await appPixChargeStatus(externalOrderId));
  } catch (error) {
    return fail(error);
  }
}
