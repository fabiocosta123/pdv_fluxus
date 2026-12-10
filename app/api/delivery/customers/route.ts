import { NextResponse } from "next/server";
import { fail } from "@/lib/http";
import { allow } from "@/lib/session";
import { listDeliveryCustomers } from "@/modules/delivery/service";

export async function GET(request: Request) {
  try {
    await allow(request, "pos");
    return NextResponse.json(await listDeliveryCustomers());
  } catch (error) {
    return fail(error);
  }
}
