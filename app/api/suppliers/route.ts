import { NextResponse } from "next/server";
import { fail } from "@/lib/http";
import { allow } from "@/lib/session";
import { listSupplierNames } from "@/modules/catalog/service";

export async function GET(request: Request) {
  try {
    await allow(request, "inventory");
    const names = await listSupplierNames();
    return NextResponse.json({ names });
  } catch (error) {
    return fail(error);
  }
}
