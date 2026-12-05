import { NextResponse } from "next/server";
import { fail } from "@/lib/http";
import { allow } from "@/lib/session";
import { catalogStamp } from "@/modules/catalog/service";

export async function GET(request: Request) {
  try {
    await allow(request, "pos");
    return NextResponse.json({ stamp: await catalogStamp(true) });
  } catch (error) {
    return fail(error);
  }
}
