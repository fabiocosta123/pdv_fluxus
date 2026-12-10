import { NextResponse } from "next/server";
import { fail } from "@/lib/http";
import { listAppCatalog } from "@/modules/delivery/integration";
import { assertDeliverySignature } from "@/modules/delivery/signature";

export async function GET(request: Request) {
  try {
    assertDeliverySignature(request, "");
    return NextResponse.json(await listAppCatalog());
  } catch (error) {
    return fail(error);
  }
}
