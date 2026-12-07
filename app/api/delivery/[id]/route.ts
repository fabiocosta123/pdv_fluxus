import { NextResponse } from "next/server";
import { fail, readJson } from "@/lib/http";
import { allow } from "@/lib/session";
import { updateDeliveryStatus } from "@/modules/delivery/service";

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: RouteContext) {
  try {
    await allow(request, "pos");
    const { id } = await params;
    const body = await readJson(request);
    return NextResponse.json(await updateDeliveryStatus(id, body));
  } catch (error) {
    return fail(error);
  }
}
