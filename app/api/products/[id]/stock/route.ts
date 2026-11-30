import { NextResponse } from "next/server";
import { fail, readJson } from "@/lib/http";
import { allow } from "@/lib/session";
import { moveProductStock } from "@/modules/catalog/service";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: RouteContext) {
  try {
    await allow(request, "inventory");
    const { id } = await params;
    const body = await readJson(request);
    const movement = await moveProductStock(id, body);
    return NextResponse.json(movement);
  } catch (error) {
    return fail(error);
  }
}
