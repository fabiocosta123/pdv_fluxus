import { NextResponse } from "next/server";
import { fail } from "@/lib/http";
import { assertDeliveryHmac } from "@/modules/integration-delivery/auth";
import { getAppCatalog } from "@/modules/integration-delivery/catalog";

/** GET /api/delivery/catalog — APP channel catalog (HMAC). */
export async function GET(request: Request) {
  try {
    assertDeliveryHmac(request, "");
    return NextResponse.json(await getAppCatalog());
  } catch (error) {
    return fail(error);
  }
}
