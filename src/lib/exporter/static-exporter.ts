import fs from "node:fs";
import path from "node:path";
import { Resvg } from "@resvg/resvg-js";
import { writePsdBuffer, type Layer, type Psd } from "ag-psd";
import JSZip from "jszip";
import sharp from "sharp";
import { pickReadableTextColor } from "../color";
import { getBrandDir, resolveSafeSubpath } from "../paths";
import type {
  BlueprintLayer,
  BrandProfile,
  CreativeBlueprint,
  ExportFormatChoice,
  PreflightWarning,
} from "../types";

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function wrapText(text: string, maxWidthPx: number, fontSizePx: number): string[] {
  const avgCharWidth = fontSizePx * 0.56;
  const maxCharsPerLine = Math.max(8, Math.floor(maxWidthPx / avgCharWidth));
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= maxCharsPerLine) {
      current += ` ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines.length ? lines : [""];
}

function getFontFilesForBrand(brand: BrandProfile): string[] {
  const brandDir = getBrandDir(brand.brandId);
  const files: string[] = [];
  for (const asset of brand.assets) {
    if (asset.kind === "font") {
      const full = resolveSafeSubpath(brandDir, asset.relativePath);
      if (fs.existsSync(full)) files.push(full);
    }
  }
  return files;
}

function resolveLayerBox(
  layer: BlueprintLayer,
  canvasW: number,
  canvasH: number
): { x: number; y: number; w: number; h: number } {
  const [bx, by, bw, bh] = layer.bbox;
  return {
    x: Math.round(bx * canvasW),
    y: Math.round(by * canvasH),
    w: Math.max(4, Math.round(bw * canvasW)),
    h: Math.max(4, Math.round(bh * canvasH)),
  };
}

function renderLayerToSvgFragment(
  layer: BlueprintLayer,
  brand: BrandProfile,
  canvasW: number,
  canvasH: number,
  bgHex: string,
  warnings: PreflightWarning[]
): string {
  const { x, y, w, h } = resolveLayerBox(layer, canvasW, canvasH);
  const brandDir = getBrandDir(brand.brandId);

  if (layer.type === "shape") {
    const fill = layer.style.resolvedColor || brand.palette.secondary;
    const opacity = layer.style.opacity ?? 0.16;
    const rx = layer.style.borderRadius ?? 20;
    return `<g id="${escapeXml(layer.id)}">
      <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${escapeXml(
      fill
    )}" fill-opacity="${opacity}" />
    </g>`;
  }

  if (layer.type === "product_image" || layer.type === "logo") {
    const asset = brand.assets.find((a) => a.assetId === layer.selectedAssetId);
    if (!asset) {
      warnings.push({
        severity: "warning",
        layerId: layer.id,
        message: `No matching ${layer.type} asset found in brand kit.`,
      });
      return "";
    }
    const rel =
      layer.type === "product_image" && asset.cutoutRelativePath
        ? asset.cutoutRelativePath
        : asset.relativePath;
    const fullPath = resolveSafeSubpath(brandDir, rel);
    if (!fs.existsSync(fullPath)) return "";

    const buf = fs.readFileSync(fullPath);
    const ext = path.extname(fullPath).toLowerCase();
    const mime =
      ext === ".svg"
        ? "image/svg+xml"
        : ext === ".jpg" || ext === ".jpeg"
        ? "image/jpeg"
        : "image/png";
    const dataUri = `data:${mime};base64,${buf.toString("base64")}`;

    return `<g id="${escapeXml(layer.id)}">
      <image href="${dataUri}" x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="xMidYMid meet" />
    </g>`;
  }

  if (layer.type === "badge") {
    const text = (layer.adaptedText || layer.originalText || "SHOP NOW").trim();
    const pillBg = layer.style.backgroundColor || brand.palette.accent;
    const contrast = pickReadableTextColor(pillBg, brand.palette);
    const rx = Math.min(layer.style.borderRadius ?? 999, Math.floor(h / 2));
    const fontFamily =
      layer.style.fontRole === "display"
        ? brand.fonts.displayFamily
        : brand.fonts.bodyFamily;
    const fontSize = Math.max(
      14,
      Math.round((layer.style.fontSizeRatio ?? 0.028) * canvasH)
    );
    const fontWeight = layer.style.fontWeight === "extrabold" ? 800 : 700;
    const cx = x + Math.round(w / 2);
    const cy = y + Math.round(h / 2) + Math.round(fontSize * 0.34);

    if (layer.maxChars && text.length > layer.maxChars) {
      warnings.push({
        severity: "warning",
        layerId: layer.id,
        message: `Text "${text}" (${text.length} chars) exceeds slot budget (${layer.maxChars}).`,
      });
    }

    return `<g id="${escapeXml(layer.id)}">
      <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${escapeXml(
      pillBg
    )}" />
      <text x="${cx}" y="${cy}" text-anchor="middle" font-family="${escapeXml(
      fontFamily
    )}, Arial, sans-serif" font-size="${fontSize}" font-weight="${fontWeight}" fill="${escapeXml(
      contrast.color
    )}">${escapeXml(text)}</text>
    </g>`;
  }

  // Text layer
  const text = (layer.adaptedText || layer.originalText || "").trim();
  if (!text) return "";

  if (layer.maxChars && text.length > layer.maxChars) {
    warnings.push({
      severity: "warning",
      layerId: layer.id,
      message: `${layer.role || layer.id} is ${
        text.length - layer.maxChars
      } chars longer than the reference budget (${layer.maxChars}).`,
    });
  }

  const preferredColor =
    layer.style.resolvedColor ||
    (layer.style.colorRole && brand.palette[layer.style.colorRole]) ||
    brand.palette.textLight;
  const contrast = pickReadableTextColor(bgHex, brand.palette, preferredColor);
  if (contrast.adjusted) {
    warnings.push({
      severity: "info",
      layerId: layer.id,
      message: `Auto-adjusted text color to ${contrast.color} for readable contrast (${contrast.ratio.toFixed(
        1
      )}:1).`,
    });
  }

  const fontFamily =
    layer.style.fontRole === "display"
      ? brand.fonts.displayFamily
      : brand.fonts.bodyFamily;
  const fontSize = Math.max(
    16,
    Math.round((layer.style.fontSizeRatio ?? 0.045) * canvasH)
  );
  const fontWeight =
    layer.style.fontWeight === "extrabold"
      ? 800
      : layer.style.fontWeight === "bold"
      ? 700
      : 400;
  const lines = wrapText(text, w, fontSize);
  const lineHeight = Math.round(fontSize * 1.18);
  const align = layer.style.align ?? "left";
  const anchor =
    align === "center" ? "middle" : align === "right" ? "end" : "start";
  const textX =
    align === "center" ? x + Math.round(w / 2) : align === "right" ? x + w : x;
  const startY = y + fontSize;

  const tspans = lines
    .map(
      (line, idx) =>
        `<tspan x="${textX}" y="${startY + idx * lineHeight}">${escapeXml(
          line
        )}</tspan>`
    )
    .join("");

  return `<g id="${escapeXml(layer.id)}">
    <text font-family="${escapeXml(
      fontFamily
    )}, Arial, sans-serif" font-size="${fontSize}" font-weight="${fontWeight}" text-anchor="${anchor}" fill="${escapeXml(
    contrast.color
  )}">${tspans}</text>
  </g>`;
}

async function svgFragmentToPsdLayer(options: {
  name: string;
  fragmentSvg: string;
  canvasW: number;
  canvasH: number;
  fontFiles: string[];
}): Promise<Layer | null> {
  const { name, fragmentSvg, canvasW, canvasH, fontFiles } = options;
  if (!fragmentSvg.trim()) return null;

  const doc = `<svg xmlns="http://www.w3.org/2000/svg" width="${canvasW}" height="${canvasH}" viewBox="0 0 ${canvasW} ${canvasH}">${fragmentSvg}</svg>`;
  const resvg = new Resvg(doc, {
    font: {
      fontFiles,
      loadSystemFonts: true,
      defaultFontFamily: "Arial",
    },
  });
  const pngBuffer = resvg.render().asPng();
  const { data, info } = await sharp(pngBuffer)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  return {
    name,
    left: 0,
    top: 0,
    right: info.width,
    bottom: info.height,
    imageData: {
      width: info.width,
      height: info.height,
      data: new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength),
    },
  };
}

export interface ExportSlideResult {
  sceneId: string;
  slideIndex: number;
  previewPngPath: string;
  editableSvgPath?: string;
  editablePsdPath?: string;
}

export interface ExportBundleResult {
  warnings: PreflightWarning[];
  previewPngPath: string;
  editableSvgPath?: string;
  editablePsdPath?: string;
  slideResults: ExportSlideResult[];
  bundleDir: string;
  zipPath: string;
}

export async function buildStaticExportBundle(options: {
  draftDir: string;
  blueprint: CreativeBlueprint;
  brand: BrandProfile;
  bgPngPath?: string;
  bgPngPaths?: string[];
  exportChoice: ExportFormatChoice;
}): Promise<ExportBundleResult> {
  const { draftDir, blueprint, brand, exportChoice } = options;
  const bundleDir = path.join(draftDir, "bundle");
  const assetsDir = path.join(bundleDir, "assets");
  const fontsDir = path.join(bundleDir, "fonts");
  fs.mkdirSync(assetsDir, { recursive: true });
  fs.mkdirSync(fontsDir, { recursive: true });

  const canvasW = blueprint.resolution.width;
  const canvasH = blueprint.resolution.height;
  const warnings: PreflightWarning[] = [];
  const fontFiles = getFontFilesForBrand(brand);
  const isCarousel = blueprint.scenes.length > 1;

  // Copy brand fonts into portable bundle
  const brandDir = getBrandDir(brand.brandId);
  for (const fontFile of fontFiles) {
    fs.copyFileSync(fontFile, path.join(fontsDir, path.basename(fontFile)));
  }

  // Copy used product & logo assets across all scenes
  const copiedAssets = new Set<string>();
  for (const scene of blueprint.scenes) {
    for (const layer of scene.layers) {
      if (
        (layer.type === "product_image" || layer.type === "logo") &&
        layer.selectedAssetId &&
        !copiedAssets.has(layer.selectedAssetId)
      ) {
        const asset = brand.assets.find((a) => a.assetId === layer.selectedAssetId);
        if (asset) {
          const srcRel =
            layer.type === "product_image" && asset.cutoutRelativePath
              ? asset.cutoutRelativePath
              : asset.relativePath;
          const srcFull = resolveSafeSubpath(brandDir, srcRel);
          if (fs.existsSync(srcFull)) {
            const prefix = layer.type === "product_image" ? "02_product" : "03_logo";
            fs.copyFileSync(
              srcFull,
              path.join(assetsDir, `${prefix}_${path.basename(srcFull)}`)
            );
            copiedAssets.add(layer.selectedAssetId);
          }
        }
      }
    }
  }

  const slideResults: ExportSlideResult[] = [];
  const copySections: string[] = [
    `# ${brand.name} — Adapted Ad Copy`,
    `- **Format:** ${blueprint.format}`,
    `- **Blueprint Archetype:** ${blueprint.archetype}`,
    `- **Resolution:** ${canvasW}x${canvasH} (${blueprint.aspectRatio})`,
    `- **Slides:** ${blueprint.scenes.length}`,
    "",
  ];

  for (let i = 0; i < blueprint.scenes.length; i++) {
    const scene = blueprint.scenes[i];
    const slideNum = String(i + 1).padStart(2, "0");
    const prefix = isCarousel ? `slide_${slideNum}_` : "";
    const resolvedBgPath =
      options.bgPngPaths?.[i] ??
      (scene.backgroundRelativePath
        ? resolveSafeSubpath(draftDir, scene.backgroundRelativePath)
        : undefined) ??
      options.bgPngPath;

    if (!resolvedBgPath || !fs.existsSync(resolvedBgPath)) {
      throw new Error(`Missing background plate for slide ${i + 1}`);
    }

    const bgOutName = isCarousel
      ? `01_background_slide_${slideNum}.png`
      : "01_background.png";
    fs.copyFileSync(resolvedBgPath, path.join(assetsDir, bgOutName));
    const bgBase64 = fs.readFileSync(resolvedBgPath).toString("base64");
    const bgHex = scene.backgroundColors[0] || brand.palette.primary;

    const sortedLayers = [...scene.layers].sort((a, b) => a.zIndex - b.zIndex);
    const layerFragments: Array<{ id: string; svg: string }> = [];
    for (const layer of sortedLayers) {
      const svg = renderLayerToSvgFragment(
        layer,
        brand,
        canvasW,
        canvasH,
        bgHex,
        warnings
      );
      if (svg) layerFragments.push({ id: layer.id, svg });
    }

    const fullSvg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${canvasW}" height="${canvasH}" viewBox="0 0 ${canvasW} ${canvasH}">
  <g id="background">
    <image href="data:image/png;base64,${bgBase64}" x="0" y="0" width="${canvasW}" height="${canvasH}" preserveAspectRatio="xMidYMid slice" />
  </g>
  ${layerFragments.map((f) => f.svg).join("\n  ")}
</svg>`;

    const previewResvg = new Resvg(fullSvg, {
      font: {
        fontFiles,
        loadSystemFonts: true,
        defaultFontFamily: "Arial",
      },
    });
    const previewPngPath = path.join(bundleDir, `${prefix}preview.png`);
    fs.writeFileSync(previewPngPath, previewResvg.render().asPng());

    let editableSvgPath: string | undefined;
    if (exportChoice === "both" || exportChoice === "svg") {
      editableSvgPath = path.join(bundleDir, `${prefix}editable.svg`);
      fs.writeFileSync(editableSvgPath, fullSvg, "utf-8");
    }

    let editablePsdPath: string | undefined;
    if (exportChoice === "both" || exportChoice === "psd") {
      const psdLayers: Layer[] = [];

      const bgRaw = await sharp(resolvedBgPath)
        .resize(canvasW, canvasH, { fit: "cover" })
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });

      psdLayers.push({
        name: "Background",
        left: 0,
        top: 0,
        right: bgRaw.info.width,
        bottom: bgRaw.info.height,
        imageData: {
          width: bgRaw.info.width,
          height: bgRaw.info.height,
          data: new Uint8ClampedArray(
            bgRaw.data.buffer,
            bgRaw.data.byteOffset,
            bgRaw.data.byteLength
          ),
        },
      });

      for (const frag of layerFragments) {
        const psdLayer = await svgFragmentToPsdLayer({
          name: frag.id,
          fragmentSvg: frag.svg,
          canvasW,
          canvasH,
          fontFiles,
        });
        if (psdLayer) psdLayers.push(psdLayer);
      }

      const psdDoc: Psd = {
        width: canvasW,
        height: canvasH,
        channels: 4,
        bitsPerChannel: 8,
        children: psdLayers,
      };

      const psdBuffer = writePsdBuffer(psdDoc);
      editablePsdPath = path.join(bundleDir, `${prefix}editable.psd`);
      fs.writeFileSync(editablePsdPath, Buffer.from(psdBuffer));
    }

    slideResults.push({
      sceneId: scene.sceneId,
      slideIndex: i,
      previewPngPath,
      editableSvgPath,
      editablePsdPath,
    });

    copySections.push(
      isCarousel
        ? `## Slide ${i + 1}${scene.slideRole ? ` (${scene.slideRole})` : ""}`
        : "## Copy Slots"
    );
    for (const l of sortedLayers.filter((layer) => layer.adaptedText)) {
      copySections.push(`- **${l.role || l.id}:** ${l.adaptedText}`);
    }
    copySections.push("");
  }

  copySections.push(
    "## Brand Palette",
    `- Primary: ${brand.palette.primary}`,
    `- Secondary: ${brand.palette.secondary}`,
    `- Accent: ${brand.palette.accent}`
  );

  // Write blueprint.json and copy.md
  fs.writeFileSync(
    path.join(bundleDir, "blueprint.json"),
    JSON.stringify(blueprint, null, 2),
    "utf-8"
  );
  fs.writeFileSync(
    path.join(bundleDir, "copy.md"),
    copySections.join("\n"),
    "utf-8"
  );

  const zipPath = path.join(draftDir, "bundle.zip");
  await zipDirectory(bundleDir, zipPath);

  const firstSlide = slideResults[0];
  return {
    warnings,
    previewPngPath: firstSlide.previewPngPath,
    editableSvgPath: firstSlide.editableSvgPath,
    editablePsdPath: firstSlide.editablePsdPath,
    slideResults,
    bundleDir,
    zipPath,
  };
}

export async function zipDirectory(
  sourceDir: string,
  outZipPath: string,
  filterFn?: (relativePath: string) => boolean
): Promise<void> {
  const zip = new JSZip();

  function walk(dir: string, relBase: string) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(full, rel);
      } else {
        if (!filterFn || filterFn(rel)) {
          zip.file(rel, fs.readFileSync(full));
        }
      }
    }
  }

  walk(sourceDir, "");
  const buf = await zip.generateAsync({
    type: "nodebuffer",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  });
  fs.writeFileSync(outZipPath, buf);
}
