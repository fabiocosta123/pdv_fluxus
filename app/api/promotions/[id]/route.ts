import { NextResponse } from "next/server";
import { fail } from "@/lib/http";
import { allow } from "@/lib/session";
import { deletePromotion } from "@/modules/promotions/service";

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    await allow(request, "inventory");
    const { id } = await context.params;
    await deletePromotion(id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return fail(error);
  }
}
