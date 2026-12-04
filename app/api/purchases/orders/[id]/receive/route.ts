import { NextResponse } from "next/server";
import { fail, readJson } from "@/lib/http";
import { allow } from "@/lib/session";
import { receivePurchaseOrder } from "@/modules/purchases/orders";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: RouteContext) {
  try {
    await allow(request, "inventory");
    const { id } = await params;
    const order = await receivePurchaseOrder(id, await readJson(request));
    return NextResponse.json(order);
  } catch (error) {
    return fail(error);
  }
}
