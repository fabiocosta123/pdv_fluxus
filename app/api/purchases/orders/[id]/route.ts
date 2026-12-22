import { NextResponse } from "next/server";
import { fail } from "@/lib/http";
import { allow } from "@/lib/session";
import { deletePurchaseOrder } from "@/modules/purchases/orders";

type RouteContext = { params: Promise<{ id: string }> };

export async function DELETE(request: Request, { params }: RouteContext) {
  try {
    await allow(request, "inventory");
    const { id } = await params;
    await deletePurchaseOrder(id);
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    return fail(error);
  }
}
