import { NextResponse } from "next/server";
import { fail, readJson } from "@/lib/http";
import { allow } from "@/lib/session";
import { catalogStamp, createProduct, listProducts } from "@/modules/catalog/service";

export async function GET(request: Request) {
  try {
    await allow(request, "pos");
    const products = await listProducts();
    const stamp = await catalogStamp(true);
    return NextResponse.json(products, { headers: { "x-catalog-stamp": stamp } });
  } catch (error) {
    return fail(error);
  }
}

export async function POST(request: Request) {
  try {
    await allow(request, "inventory");
    const body = await readJson(request);
    const product = await createProduct(body);
    return NextResponse.json(product, { status: 201 });
  } catch (error) {
    return fail(error);
  }
}
