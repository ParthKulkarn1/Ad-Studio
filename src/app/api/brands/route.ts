import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { normalizeHex } from "@/lib/color";
import { getBrandDir } from "@/lib/paths";
import { listBrands, saveBrand } from "@/lib/store";
import type { BrandProfile } from "@/lib/types";

const CreateBrandSchema = z.object({
  name: z.string().min(1).max(120),
  tagline: z.string().max(240).default(""),
  voice: z.string().max(500).default("Clear, confident, benefit-driven."),
  valueProps: z.array(z.string()).default([]),
  ctaDefault: z.string().max(40).default("Shop Now"),
  palette: z
    .object({
      primary: z.string().default("#1B3B36"),
      secondary: z.string().default("#F4EFEA"),
      accent: z.string().default("#D97757"),
      background: z.string().default("#FFFFFF"),
      textDark: z.string().default("#111827"),
      textLight: z.string().default("#FFFFFF"),
    })
    .default({}),
  fonts: z
    .object({
      displayFamily: z.string().default("Georgia"),
      bodyFamily: z.string().default("Arial"),
    })
    .default({}),
});

export async function GET() {
  return NextResponse.json({ brands: listBrands() });
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = CreateBrandSchema.parse(body);
    const brandId = `brand_${randomUUID().slice(0, 8)}`;
    getBrandDir(brandId);
    const now = new Date().toISOString();

    const profile: BrandProfile = {
      brandId,
      name: parsed.name.trim(),
      tagline: parsed.tagline.trim(),
      voice: parsed.voice.trim(),
      valueProps: parsed.valueProps.map((v) => v.trim()).filter(Boolean),
      ctaDefault: parsed.ctaDefault.trim() || "Shop Now",
      palette: {
        primary: normalizeHex(parsed.palette.primary, "#1B3B36"),
        secondary: normalizeHex(parsed.palette.secondary, "#F4EFEA"),
        accent: normalizeHex(parsed.palette.accent, "#D97757"),
        background: normalizeHex(parsed.palette.background, "#FFFFFF"),
        textDark: normalizeHex(parsed.palette.textDark, "#111827"),
        textLight: normalizeHex(parsed.palette.textLight, "#FFFFFF"),
      },
      fonts: {
        displayFamily: parsed.fonts.displayFamily.trim() || "Georgia",
        bodyFamily: parsed.fonts.bodyFamily.trim() || "Arial",
      },
      assets: [],
      createdAt: now,
      updatedAt: now,
    };

    const saved = saveBrand(profile);
    return NextResponse.json({ brand: saved }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create brand" },
      { status: 400 }
    );
  }
}
