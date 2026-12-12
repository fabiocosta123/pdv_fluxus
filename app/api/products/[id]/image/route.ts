import { NextResponse } from "next/server";
import { fail } from "@/lib/http";
import { allow } from "@/lib/session";
import { clearProductImage, storeProductImage } from "@/modules/catalog/image";
import { AppError } from "@/modules/shared/errors";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: RouteContext) {
  try {
    await allow(request, "inventory");
    const { id } = await params;
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) throw new AppError("Escolha uma foto", 400);
    const product = await storeProductImage(id, {
      type: file.type,
      bytes: Buffer.from(await file.arrayBuffer()),
    });
    return NextResponse.json(product);
  } catch (error) {
    return fail(error);
  }
}

export async function DELETE(request: Request, { params }: RouteContext) {
  try {
    await allow(request, "inventory");
    const { id } = await params;
    const product = await clearProductImage(id);
    return NextResponse.json(product);
  } catch (error) {
    return fail(error);
  }
}
