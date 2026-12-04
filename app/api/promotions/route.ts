import { NextResponse } from "next/server";
import { fail, readJson } from "@/lib/http";
import { allow } from "@/lib/session";
import { createPromotion, listPromotions } from "@/modules/promotions/service";

export async function GET(request: Request) {
  try {
    await allow(request, "inventory");
    return NextResponse.json(await listPromotions());
  } catch (error) {
    return fail(error);
  }
}

export async function POST(request: Request) {
  try {
    await allow(request, "inventory");
    const promotion = await createPromotion(await readJson(request));
    return NextResponse.json(promotion, { status: 201 });
  } catch (error) {
    return fail(error);
  }
}
