import { NextResponse } from "next/server";
import { fail } from "@/lib/http";
import { appOrderFulfillment } from "@/modules/delivery/integration";
import { assertDeliverySignature } from "@/modules/delivery/signature";

type RouteContext = { params: Promise<{ externalOrderId: string }> };

export async function GET(request: Request, { params }: RouteContext) {
  try {
    assertDeliverySignature(request, "");
    const { externalOrderId } = await params;
    return NextResponse.json(await appOrderFulfillment(externalOrderId));
  } catch (error) {
    return fail(error);
  }
}
