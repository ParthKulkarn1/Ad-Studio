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

/**
 * Computes a 64-bit DCT perceptual hash (pHash) as a 16-character hex string.
 * Resizes the image to 32x32 grayscale, evaluates the top-left 8x8 DCT
 * low-frequency coefficients, and thresholds against the median (excluding DC).
 */
export async function computePerceptualHash(
  input: string | Buffer
): Promise<string> {
  const N = 32;
  const { data } = await sharp(input)
    .grayscale()
    .resize(N, N, { fit: "fill" })
    .raw()
    .toBuffer({ resolveWithObject: true });

  const dctVals: number[] = [];
  for (let u = 0; u < 8; u++) {
    for (let v = 0; v < 8; v++) {
      let sum = 0;
      for (let x = 0; x < N; x++) {
        const cosX = Math.cos(((2 * x + 1) * u * Math.PI) / (2 * N));
        for (let y = 0; y < N; y++) {
          const cosY = Math.cos(((2 * y + 1) * v * Math.PI) / (2 * N));
          sum += data[x * N + y] * cosX * cosY;
        }
      }
      dctVals.push(sum);
    }
  }

  // Exclude DC term (index 0) when computing median threshold
  const ac = dctVals.slice(1).sort((a, b) => a - b);
  const median = ac[Math.floor(ac.length / 2)] ?? 0;

  let bits = 0n;
  for (let i = 0; i < 64; i++) {
    if (dctVals[i] > median) {
      bits |= 1n << BigInt(63 - i);
    }
  }
  return bits.toString(16).padStart(16, "0");
}

export function hammingDistanceHex(hashA: string, hashB: string): number {
  if (!hashA || !hashB) return 64;
  let xor = BigInt(`0x${hashA}`) ^ BigInt(`0x${hashB}`);
  let dist = 0;
  while (xor > 0n) {
    dist += Number(xor & 1n);
    xor >>= 1n;
  }
  return dist;
}

export function pHashSimilarity(hashA: string, hashB: string): number {
  return 1 - hammingDistanceHex(hashA, hashB) / 64;
}

/**
 * Deterministic visual reproducibility heuristic (1–10) for offline/local scoring
 * based on contrast range, channel balance, and clean aspect ratio.
 */
export async function computeVisualReproducibilityHeuristic(
  filePath: string
): Promise<{ score: number; reason: string }> {
  const image = sharp(filePath);
  const [meta, stats] = await Promise.all([image.metadata(), image.stats()]);
  const width = meta.width ?? 1080;
  const height = meta.height ?? 1080;
  const ratio = width / Math.max(1, height);

  const avgStdev =
    (stats.channels[0].stdev +
      stats.channels[1].stdev +
      stats.channels[2].stdev) /
    3;

  let score = 6.2;
  const notes: string[] = [];

  // Good visual contrast without extreme noise
  if (avgStdev >= 35 && avgStdev <= 82) {
    score += 1.6;
    notes.push("balanced visual contrast");
  } else if (avgStdev < 18) {
    score -= 1.0;
    notes.push("low contrast variance");
  } else {
    score += 0.6;
    notes.push("high visual density");
  }

  // Standard social ad ratios (1:1, 4:5, 9:16, 16:9) swap cleanly
  if (
    Math.abs(ratio - 1) < 0.08 ||
    Math.abs(ratio - 0.8) < 0.08 ||
    Math.abs(ratio - 9 / 16) < 0.08
  ) {
    score += 1.2;
    notes.push("standard ad aspect ratio");
  }

  if (Math.min(width, height) >= 600) {
    score += 0.5;
    notes.push("crisp resolution");
  }

  const clamped = Math.max(1, Math.min(10, Number(score.toFixed(1))));
  return {
    score: clamped,
    reason: `Visual clarity heuristic: ${notes.join(", ")}.`,
  };
}
