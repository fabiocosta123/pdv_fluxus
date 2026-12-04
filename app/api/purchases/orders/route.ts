import { NextResponse } from "next/server";
import { fail, readJson } from "@/lib/http";
import { allow } from "@/lib/session";
import { createPurchaseOrder, listPurchaseOrders } from "@/modules/purchases/orders";

export async function GET(request: Request) {
  try {
    await allow(request, "inventory");
    return NextResponse.json(await listPurchaseOrders());
  } catch (error) {
    return fail(error);
  }
}

export async function POST(request: Request) {
  try {
    await allow(request, "inventory");
    const order = await createPurchaseOrder(await readJson(request));
    return NextResponse.json(order, { status: 201 });
  } catch (error) {
    return fail(error);
  }
}
