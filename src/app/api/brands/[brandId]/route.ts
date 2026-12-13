import fs from "node:fs";
import { NextResponse } from "next/server";
import { getBrandDir } from "@/lib/paths";
import { deleteBrand, getBrand, saveBrand } from "@/lib/store";

export async function GET(
  _req: Request,
  context: { params: Promise<{ brandId: string }> }
) {
  const { brandId } = await context.params;
  const brand = getBrand(brandId);
  if (!brand) {
    return NextResponse.json({ error: "Brand not found" }, { status: 404 });
  }
  return NextResponse.json({ brand });
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ brandId: string }> }
) {
  const { brandId } = await context.params;
  const existing = getBrand(brandId);
  if (!existing) {
    return NextResponse.json({ error: "Brand not found" }, { status: 404 });
  }
  const patch = (await req.json()) as Partial<typeof existing>;
  const updated = saveBrand({
    ...existing,
    ...patch,
    brandId: existing.brandId,
    assets: existing.assets,
  });
  return NextResponse.json({ brand: updated });
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ brandId: string }> }
) {
  const { brandId } = await context.params;
  const dir = getBrandDir(brandId);
  deleteBrand(brandId);
  if (fs.existsSync(dir)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  return NextResponse.json({ ok: true });
}
