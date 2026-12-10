import { NextResponse } from "next/server";
import { fail } from "@/lib/http";
import { assertDeliveryHmac } from "@/modules/integration-delivery/auth";
import { getAppPixChargeStatus } from "@/modules/integration-delivery/pix";

type RouteContext = { params: Promise<{ externalOrderId: string }> };

/** GET /api/delivery/pix/charges/:externalOrderId — poll MyCredit via PDV (HMAC). */
export async function GET(request: Request, { params }: RouteContext) {
  try {
    assertDeliveryHmac(request, "");
    const { externalOrderId } = await params;
    return NextResponse.json(await getAppPixChargeStatus(externalOrderId));
  } catch (error) {
    return fail(error);
  }
}
