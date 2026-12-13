import type { BrandPalette } from "./types";

export function normalizeHex(hex: string, fallback = "#111827"): string {
  const cleaned = hex.trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return `#${cleaned.toUpperCase()}`;
  }
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    const expanded = cleaned
      .split("")
      .map((c) => c + c)
      .join("");
    return `#${expanded.toUpperCase()}`;
  }
  return fallback;
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const norm = normalizeHex(hex).slice(1);
  return {
    r: parseInt(norm.slice(0, 2), 16),
    g: parseInt(norm.slice(2, 4), 16),
    b: parseInt(norm.slice(4, 6), 16),
  };
}

export function relativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const linear = [r, g, b].map((channel) => {
    const s = channel / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

export function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const bright = Math.max(l1, l2);
  const dark = Math.min(l1, l2);
  return (bright + 0.05) / (dark + 0.05);
}

export function pickReadableTextColor(
  backgroundHex: string,
  palette: BrandPalette,
  preferredHex?: string
): { color: string; ratio: number; adjusted: boolean } {
  if (preferredHex) {
    const r = contrastRatio(backgroundHex, preferredHex);
    if (r >= 4.5) {
      return { color: normalizeHex(preferredHex), ratio: r, adjusted: false };
    }
  }

  const candidates = [
    palette.textLight,
    palette.textDark,
    palette.secondary,
    palette.primary,
    "#FFFFFF",
    "#111827",
  ];

  let bestColor = candidates[0];
  let bestRatio = 0;
  for (const cand of candidates) {
    const ratio = contrastRatio(backgroundHex, cand);
    if (ratio > bestRatio) {
      bestRatio = ratio;
      bestColor = cand;
    }
  }

  return {
    color: normalizeHex(bestColor),
    ratio: bestRatio,
    adjusted: preferredHex
      ? normalizeHex(preferredHex) !== normalizeHex(bestColor)
      : false,
  };
}

export function shiftHexBrightness(hex: string, factor: number): string {
  const { r, g, b } = hexToRgb(hex);
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  const nr = clamp(r * factor);
  const ng = clamp(g * factor);
  const nb = clamp(b * factor);
  return `#${[nr, ng, nb]
    .map((x) => x.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase()}`;
}
