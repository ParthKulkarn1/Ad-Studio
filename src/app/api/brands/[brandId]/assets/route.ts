import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { createProductCutout, inspectImage } from "@/lib/image-tools";
import { getBrandDir, sanitizeId } from "@/lib/paths";
import { getBrand, saveBrand } from "@/lib/store";
import type { AssetKind, BrandAsset } from "@/lib/types";

export async function POST(
  req: Request,
  context: { params: Promise<{ brandId: string }> }
) {
  try {
    const { brandId } = await context.params;
    const brand = getBrand(brandId);
    if (!brand) {
      return NextResponse.json({ error: "Brand not found" }, { status: 404 });
    }

    const form = await req.formData();
    const file = form.get("file");
    const kind = (String(form.get("kind") || "product_cutout") as AssetKind);
    const label = String(form.get("label") || "").trim();
    const variant = form.get("variant")
      ? (String(form.get("variant")) as BrandAsset["variant"])
      : undefined;

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Missing file field" }, { status: 400 });
    }

    const brandDir = getBrandDir(brandId);
    const assetId = `asset_${randomUUID().slice(0, 8)}`;
    const ext = path.extname(file.name).toLowerCase() || ".png";
    const safeFilename = `${assetId}_${sanitizeId(path.basename(file.name, ext))}${ext}`;
    const folder =
      kind === "font"
        ? "fonts"
        : kind === "logo"
        ? "logos"
        : kind === "background"
        ? "backgrounds"
        : "raw";

    const relPath = `${folder}/${safeFilename}`;
    const absPath = path.join(brandDir, relPath);
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    const bytes = Buffer.from(await file.arrayBuffer());
    fs.writeFileSync(absPath, bytes);

    const newAsset: BrandAsset = {
      assetId,
      kind,
      label: label || path.basename(file.name, ext),
      variant,
      originalFilename: file.name,
      mimeType: file.type || "application/octet-stream",
      relativePath: relPath,
    };

    if (kind === "product_cutout") {
      const cutoutRel = `cutouts/${assetId}_cutout.png`;
      const cutoutAbs = path.join(brandDir, cutoutRel);
      const cutoutDims = await createProductCutout(absPath, cutoutAbs);
      const info = await inspectImage(cutoutAbs);
      newAsset.cutoutRelativePath = cutoutRel;
      newAsset.width = cutoutDims.width;
      newAsset.height = cutoutDims.height;
      newAsset.aspectRatio = Number(
        (cutoutDims.width / Math.max(1, cutoutDims.height)).toFixed(2)
      );
      newAsset.dominantColor = info.dominantHex;
    } else if (kind === "logo" || kind === "background") {
      try {
        const info = await inspectImage(absPath);
        newAsset.width = info.width;
        newAsset.height = info.height;
        newAsset.dominantColor = info.dominantHex;
      } catch {
        // SVG or non-raster inspect fallback
      }
    }

    const updated = saveBrand({
      ...brand,
      assets: [...brand.assets, newAsset],
    });

    return NextResponse.json({ brand: updated, asset: newAsset }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Asset upload failed" },
      { status: 500 }
    );
  }
}
