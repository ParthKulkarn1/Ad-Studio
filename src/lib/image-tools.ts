import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { shiftHexBrightness } from "./color";

export interface ImageMetadataInfo {
  width: number;
  height: number;
  aspectRatio: string;
  hasAlpha: boolean;
  dominantHex: string;
}

export function formatAspectRatio(width: number, height: number): string {
  const ratio = width / Math.max(1, height);
  if (Math.abs(ratio - 1) < 0.08) return "1:1";
  if (Math.abs(ratio - 0.8) < 0.08) return "4:5";
  if (Math.abs(ratio - 9 / 16) < 0.08) return "9:16";
  if (Math.abs(ratio - 16 / 9) < 0.08) return "16:9";
  if (Math.abs(ratio - 4 / 3) < 0.08) return "4:3";
  return `${width}:${height}`;
}

export async function inspectImage(filePath: string): Promise<ImageMetadataInfo> {
  const image = sharp(filePath);
  const [meta, stats] = await Promise.all([image.metadata(), image.stats()]);
  const width = meta.width ?? 1080;
  const height = meta.height ?? 1080;
  const dom = stats.dominant;
  const dominantHex = `#${[dom.r, dom.g, dom.b]
    .map((c) => Math.max(0, Math.min(255, Math.round(c))).toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase()}`;

  return {
    width,
    height,
    aspectRatio: formatAspectRatio(width, height),
    hasAlpha: Boolean(meta.hasAlpha),
    dominantHex,
  };
}

/**
 * Creates a clean transparent PNG cutout for product images.
 * - If the source already has transparency, trims transparent margins.
 * - If opaque (e.g., studio white/solid backdrop), samples corner pixels and keys
 *   out the uniform backdrop with smooth edge feathering.
 */
export async function createProductCutout(
  inputPath: string,
  outputPngPath: string
): Promise<{ width: number; height: number }> {
  fs.mkdirSync(path.dirname(outputPngPath), { recursive: true });
  const ext = path.extname(inputPath).toLowerCase();

  if (ext === ".svg") {
    const rendered = await sharp(inputPath, { density: 300 })
      .ensureAlpha()
      .trim()
      .png()
      .toBuffer();
    fs.writeFileSync(outputPngPath, rendered);
    const meta = await sharp(rendered).metadata();
    return { width: meta.width ?? 512, height: meta.height ?? 512 };
  }

  const { data, info } = await sharp(inputPath)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { width, height, channels } = info;

  // Check if image already uses meaningful alpha transparency
  let transparentPixels = 0;
  const totalPixels = width * height;
  for (let i = 3; i < data.length; i += channels) {
    if (data[i] < 245) transparentPixels++;
  }

  let processedBuffer: Buffer;
  if (transparentPixels > totalPixels * 0.05) {
    processedBuffer = await sharp(inputPath).ensureAlpha().trim().png().toBuffer();
  } else {
    // Sample 4 corners to detect solid studio backdrop color
    const sampleCoords = [
      [0, 0],
      [width - 1, 0],
      [0, height - 1],
      [width - 1, height - 1],
    ];
    let bgR = 0;
    let bgG = 0;
    let bgB = 0;
    for (const [sx, sy] of sampleCoords) {
      const idx = (sy * width + sx) * channels;
      bgR += data[idx];
      bgG += data[idx + 1];
      bgB += data[idx + 2];
    }
    bgR /= 4;
    bgG /= 4;
    bgB /= 4;

    // Check if corners are reasonably consistent (studio background)
    let maxCornerDiff = 0;
    for (const [sx, sy] of sampleCoords) {
      const idx = (sy * width + sx) * channels;
      const diff = Math.hypot(data[idx] - bgR, data[idx + 1] - bgG, data[idx + 2] - bgB);
      if (diff > maxCornerDiff) maxCornerDiff = diff;
    }

    if (maxCornerDiff < 55) {
      const copy = Buffer.from(data);
      const lowThreshold = 24;
      const highThreshold = 58;
      for (let i = 0; i < copy.length; i += channels) {
        const dist = Math.hypot(
          copy[i] - bgR,
          copy[i + 1] - bgG,
          copy[i + 2] - bgB
        );
        if (dist <= lowThreshold) {
          copy[i + 3] = 0;
        } else if (dist < highThreshold) {
          const alphaFactor = (dist - lowThreshold) / (highThreshold - lowThreshold);
          copy[i + 3] = Math.round(copy[i + 3] * alphaFactor);
        }
      }
      processedBuffer = await sharp(copy, {
        raw: { width, height, channels },
      })
        .trim()
        .png()
        .toBuffer();
    } else {
      // Complex photo without solid background: keep clean PNG with rounded-corner-friendly frame
      processedBuffer = await sharp(inputPath).ensureAlpha().png().toBuffer();
    }
  }

  fs.writeFileSync(outputPngPath, processedBuffer);
  const finalMeta = await sharp(processedBuffer).metadata();
  return {
    width: finalMeta.width ?? width,
    height: finalMeta.height ?? height,
  };
}

/**
 * Generates a clean procedural studio background PNG (used in Local fallback mode
 * or when no generative scene is requested).
 */
export async function generateStudioBackgroundPng(options: {
  width: number;
  height: number;
  primaryHex: string;
  secondaryHex: string;
  accentHex: string;
  outputPath: string;
}): Promise<void> {
  const { width, height, primaryHex, secondaryHex, accentHex, outputPath } = options;
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });

  const deep = shiftHexBrightness(primaryHex, 0.72);
  const glow = accentHex;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <defs>
      <linearGradient id="studioBg" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${primaryHex}" />
        <stop offset="65%" stop-color="${deep}" />
        <stop offset="100%" stop-color="${shiftHexBrightness(deep, 0.8)}" />
      </linearGradient>
      <radialGradient id="studioGlow" cx="72%" cy="52%" r="58%">
        <stop offset="0%" stop-color="${glow}" stop-opacity="0.34" />
        <stop offset="60%" stop-color="${secondaryHex}" stop-opacity="0.08" />
        <stop offset="100%" stop-color="${primaryHex}" stop-opacity="0" />
      </radialGradient>
    </defs>
    <rect width="${width}" height="${height}" fill="url(#studioBg)" />
    <rect width="${width}" height="${height}" fill="url(#studioGlow)" />
  </svg>`;

  await sharp(Buffer.from(svg)).png().toFile(outputPath);
}
