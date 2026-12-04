import { NextResponse } from "next/server";
import { fail } from "@/lib/http";
import { allow } from "@/lib/session";
import { activeOffers } from "@/modules/promotions/service";

export async function GET(request: Request) {
  try {
    await allow(request, "pos");
    return NextResponse.json(await activeOffers());
  } catch (error) {
    return fail(error);
  }
}
