import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readPsd } from "ag-psd";
import JSZip from "jszip";
import sharp from "sharp";
import { createProductCutout, inspectImage } from "../lib/image-tools";
import { getBrandDir, getDraftDir, getReferenceDir } from "../lib/paths";
import { regenerateDraftPart, runDraftGeneration } from "../lib/pipeline/draft-runner";
import { closeDb, saveBrand, saveReference } from "../lib/store";

async function main() {
  const tmpData = fs.mkdtempSync(path.join(os.tmpdir(), "ad-studio-test-"));
  process.env.AD_STUDIO_DATA_DIR = tmpData;

  try {
    // 1. Seed a Brand Kit with logo + studio product photo
    const brandId = "brand_test";
    const brandDir = getBrandDir(brandId);
    const logosDir = path.join(brandDir, "logos");
    const rawDir = path.join(brandDir, "raw");
    const cutoutsDir = path.join(brandDir, "cutouts");
    fs.mkdirSync(logosDir, { recursive: true });
    fs.mkdirSync(rawDir, { recursive: true });
    fs.mkdirSync(cutoutsDir, { recursive: true });

    const logoSvgPath = path.join(logosDir, "logo.svg");
    fs.writeFileSync(
      logoSvgPath,
      `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="80" viewBox="0 0 240 80">
        <rect width="240" height="80" rx="16" fill="#FFFFFF"/>
        <text x="120" y="50" text-anchor="middle" font-family="Arial" font-size="30" font-weight="bold" fill="#1B3B36">AURA</text>
      </svg>`,
      "utf-8"
    );

    const productRawPath = path.join(rawDir, "bottle.png");
    await sharp(
      Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="500">
          <rect width="400" height="500" fill="#FFFFFF"/>
          <rect x="130" y="120" width="140" height="290" rx="26" fill="#D97757"/>
          <rect x="165" y="70" width="70" height="55" rx="8" fill="#1B3B36"/>
        </svg>`
      )
    )
      .png()
      .toFile(productRawPath);

    const productCutoutPath = path.join(cutoutsDir, "bottle_cutout.png");
    const cutoutDims = await createProductCutout(productRawPath, productCutoutPath);
    assert(cutoutDims.width < 300, "Cutout should trim white studio margin");

    saveBrand({
      brandId,
      name: "Aura Botanicals",
      tagline: "Clinical barrier repair in 14 days",
      voice: "Modern, crisp, trustworthy",
      valueProps: [
        "14-Day Barrier Repair Serum",
        "Peptides + Ceramides for Glass Skin",
        "DERM TESTED",
      ],
      ctaDefault: "Get 20% Off",
      palette: {
        primary: "#1B3B36",
        secondary: "#F4EFEA",
        accent: "#D97757",
        background: "#FFFFFF",
        textDark: "#111827",
        textLight: "#FFFFFF",
      },
      fonts: { displayFamily: "Georgia", bodyFamily: "Arial" },
      assets: [
        {
          assetId: "asset_logo",
          kind: "logo",
          label: "Aura Logo",
          variant: "light_bg",
          originalFilename: "logo.svg",
          mimeType: "image/svg+xml",
          relativePath: "logos/logo.svg",
        },
        {
          assetId: "asset_prod",
          kind: "product_cutout",
          label: "Peptide Serum",
          originalFilename: "bottle.png",
          mimeType: "image/png",
          relativePath: "raw/bottle.png",
          cutoutRelativePath: "cutouts/bottle_cutout.png",
          width: cutoutDims.width,
          height: cutoutDims.height,
        },
      ],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    // 2. Seed a Reference Ad (1080x1080)
    const refId = "ref_test";
    const refDir = getReferenceDir(refId);
    const refPath = path.join(refDir, "ref.png");
    await sharp(
      Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1080">
          <rect width="1080" height="540" fill="#EEEEEE"/>
          <rect y="540" width="1080" height="540" fill="#1F2937"/>
        </svg>`
      )
    )
      .png()
      .toFile(refPath);

    const refInfo = await inspectImage(refPath);
    saveReference({
      refId,
      title: "Winning Skincare Ad",
      sourceType: "upload",
      format: "static",
      nicheTags: ["skincare"],
      relativePath: "ref.png",
      mimeType: "image/png",
      width: refInfo.width,
      height: refInfo.height,
      aspectRatio: refInfo.aspectRatio,
      createdAt: new Date().toISOString(),
    });

    // 3. Run Draft Generation (Local mode, Both PSD + SVG)
    const draft = await runDraftGeneration({
      brandId,
      refId,
      executionMode: "local",
      exportChoice: "both",
    });

    assert.equal(draft.status, "completed", `Draft failed: ${draft.error}`);
    const draftDir = getDraftDir(draft.draftId);
    const previewPath = path.join(draftDir, draft.artifacts.previewPng!);
    const svgPath = path.join(draftDir, draft.artifacts.editableSvg!);
    const psdPath = path.join(draftDir, draft.artifacts.editablePsd!);
    const zipPath = path.join(draftDir, draft.artifacts.zipPath!);

    assert(fs.existsSync(previewPath), "preview.png missing");
    assert(fs.existsSync(svgPath), "editable.svg missing");
    assert(fs.existsSync(psdPath), "editable.psd missing");
    assert(fs.existsSync(zipPath), "bundle.zip missing");

    // Verify SVG contains layered groups & adapted copy
    const svgContent = fs.readFileSync(svgPath, "utf-8");
    assert(svgContent.includes('<g id="headline">'), "SVG missing headline group");
    const svgPlainText = svgContent.replace(/<[^>]+>/g, " ");
    assert(
      svgPlainText.includes("14-Day") &&
        svgPlainText.includes("Barrier") &&
        svgPlainText.includes("Repair") &&
        svgPlainText.includes("Serum"),
      "SVG missing adapted headline"
    );

    // Verify PSD parses back cleanly with multiple named layers
    const parsedPsd = readPsd(fs.readFileSync(psdPath), {
      skipLayerImageData: true,
      skipCompositeImageData: true,
      useImageData: true,
    });
    assert.equal(parsedPsd.width, 1080);
    assert.equal(parsedPsd.height, 1080);
    const layerNames = (parsedPsd.children || []).map((c) => c.name);
    assert(layerNames.includes("Background"), "PSD missing Background layer");
    assert(layerNames.includes("headline"), "PSD missing headline layer");
    assert(layerNames.includes("hero_product"), "PSD missing hero_product layer");

    // Verify ZIP archive contents
    const zip = await JSZip.loadAsync(fs.readFileSync(zipPath));
    const zipFiles = Object.keys(zip.files);
    assert(zipFiles.includes("editable.psd"), "ZIP missing editable.psd");
    assert(zipFiles.includes("editable.svg"), "ZIP missing editable.svg");
    assert(zipFiles.includes("preview.png"), "ZIP missing preview.png");
    assert(zipFiles.includes("copy.md"), "ZIP missing copy.md");

    // 4. Test Quick Copy Swap & Re-package
    const updated = await regenerateDraftPart({
      draftId: draft.draftId,
      action: "update_copy",
      layerUpdates: { headline: "Updated Custom Headline" },
    });
    const updatedSvgPlain = fs
      .readFileSync(path.join(draftDir, updated.artifacts.editableSvg!), "utf-8")
      .replace(/<[^>]+>/g, " ");
    assert(
      updatedSvgPlain.includes("Updated") &&
        updatedSvgPlain.includes("Custom") &&
        updatedSvgPlain.includes("Headline"),
      "Regenerated SVG missing updated copy"
    );

    console.log("ALL PIPELINE CHECKS PASSED:", {
      draftId: draft.draftId,
      providerUsed: draft.providerUsed,
      psdLayers: layerNames,
      zipEntries: zipFiles.length,
    });
  } finally {
    closeDb();
    try {
      fs.rmSync(tmpData, { recursive: true, force: true });
    } catch {
      // Ignore Windows handle release delay on temp dir cleanup
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
