import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import type {
  AppSettings,
  BrandProfile,
  CreativeBlueprint,
  ExecutionMode,
  ReferenceAd,
} from "../types";
import { pickReadableTextColor, shiftHexBrightness } from "../color";
import { generateStudioBackgroundPng } from "../image-tools";

export interface SynthesisPlanResult {
  blueprint: CreativeBlueprint;
  providerUsed: string;
  backgroundBuffer?: Buffer;
}

const BLUEPRINT_INSTRUCTIONS = `You are a senior performance creative director & layout engineer.
Given a reference advertisement image and a target BrandProfile JSON:
1. Analyze the reference ad's visual hierarchy, layout zones, archetype, and text slots.
2. Produce a CreativeBlueprint JSON matching the exact resolution & aspect ratio of the reference ad, adapted to the target brand's voice, valueProps, ctaDefault, palette, and available assets.
3. Choose the best matching product assetId from brand.assets (kind == "product_cutout") and logo assetId (kind == "logo").
4. Keep adaptedText concise and within maxChars so text never overflows.
5. Return ONLY valid JSON matching this schema:
{
  "archetype": "string",
  "backgroundMode": "gradient" | "solid" | "generated_scene",
  "backgroundPrompt": "clean visual scene prompt with NO text, NO logos, NO products",
  "backgroundColors": ["#HEX1", "#HEX2"],
  "layers": [
    {
      "id": "string",
      "type": "shape" | "product_image" | "text" | "badge" | "logo",
      "zIndex": 10,
      "bbox": [x, y, w, h],
      "role": "eyebrow" | "headline" | "subhead" | "cta" | "badge" | "brand_mark" | "hero_product" | "accent_panel",
      "originalText": "string or empty",
      "adaptedText": "string or empty",
      "maxChars": 45,
      "style": {
        "fontRole": "display" | "body",
        "fontSizeRatio": 0.055,
        "fontWeight": "regular" | "bold" | "extrabold",
        "colorRole": "primary" | "secondary" | "accent" | "background" | "textDark" | "textLight",
        "align": "left" | "center" | "right",
        "borderRadius": 12
      },
      "selectedAssetId": "assetId if logo or product_image"
    }
  ]
}`;

function extractJsonObject(raw: string): Record<string, unknown> {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const firstBrace = candidate.indexOf("{");
  const lastBrace = candidate.lastIndexOf("}");
  if (firstBrace === -1 || lastBrace === -1) {
    throw new Error("Model output did not contain a JSON object");
  }
  return JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
}

function selectBestAssets(brand: BrandProfile): {
  productAssetId?: string;
  logoAssetId?: string;
} {
  const product = brand.assets.find((a) => a.kind === "product_cutout");
  const logo =
    brand.assets.find((a) => a.kind === "logo" && a.variant === "light_bg") ??
    brand.assets.find((a) => a.kind === "logo");
  return {
    productAssetId: product?.assetId,
    logoAssetId: logo?.assetId,
  };
}

/**
 * Deterministic local layout analyzer & fallback synthesizer.
 * Inspects reference brightness zones with Sharp so Local Mode always produces
 * a crisp, brand-adapted multi-layer blueprint even offline.
 */
async function buildHeuristicBlueprint(
  ref: ReferenceAd,
  refImagePath: string,
  brand: BrandProfile,
  blueprintId: string
): Promise<CreativeBlueprint> {
  const meta = await sharp(refImagePath).metadata();
  const width = meta.width ?? ref.width ?? 1080;
  const height = meta.height ?? ref.height ?? 1080;
  const isTall = height / Math.max(1, width) > 1.25;

  // Inspect top vs bottom luminance to pick layout orientation
  const halfH = Math.max(1, Math.floor(height / 2));
  const [topStats, bottomStats] = await Promise.all([
    sharp(refImagePath)
      .extract({ left: 0, top: 0, width, height: halfH })
      .stats(),
    sharp(refImagePath)
      .extract({ left: 0, top: halfH, width, height: height - halfH })
      .stats(),
  ]);

  const topMean =
    (topStats.channels[0].mean +
      topStats.channels[1].mean +
      topStats.channels[2].mean) /
    3;
  const bottomMean =
    (bottomStats.channels[0].mean +
      bottomStats.channels[1].mean +
      bottomStats.channels[2].mean) /
    3;

  const { productAssetId, logoAssetId } = selectBestAssets(brand);
  const bgPrimary = brand.palette.primary;
  const bgSecondary = shiftHexBrightness(brand.palette.primary, 0.7);
  const headlineText =
    brand.valueProps[0] || brand.tagline || `${brand.name} — Crafted Better`;
  const subheadText =
    brand.valueProps[1] ||
    brand.tagline ||
    "Designed for everyday performance and lasting quality.";
  const badgeText = brand.valueProps[2] || "BEST SELLER";
  const ctaText = brand.ctaDefault || "Shop Now";

  const productAtTop = topMean > bottomMean && !isTall;

  const layers: CreativeBlueprint["scenes"][0]["layers"] = [
    {
      id: "accent_card",
      type: "shape",
      zIndex: 5,
      bbox: productAtTop ? [0.06, 0.50, 0.88, 0.44] : [0.06, 0.06, 0.88, 0.36],
      role: "accent_panel",
      style: {
        colorRole: "secondary",
        resolvedColor: brand.palette.secondary,
        borderRadius: 28,
        opacity: 0.14,
      },
    },
    ...(logoAssetId
      ? [
          {
            id: "brand_logo",
            type: "logo" as const,
            zIndex: 30,
            bbox: [0.08, 0.055, 0.22, 0.075] as [number, number, number, number],
            role: "brand_mark" as const,
            style: { align: "left" as const },
            selectedAssetId: logoAssetId,
          },
        ]
      : []),
    {
      id: "top_badge",
      type: "badge",
      zIndex: 25,
      bbox: [0.64, 0.058, 0.28, 0.055],
      role: "badge",
      originalText: "FEATURED",
      adaptedText: badgeText.slice(0, 20).toUpperCase(),
      maxChars: 20,
      style: {
        fontRole: "body",
        fontSizeRatio: 0.022,
        fontWeight: "bold",
        colorRole: "accent",
        backgroundColor: brand.palette.accent,
        align: "center",
        borderRadius: 999,
      },
    },
    {
      id: "headline",
      type: "text",
      zIndex: 25,
      bbox: productAtTop ? [0.09, 0.54, 0.82, 0.16] : [0.09, 0.16, 0.82, 0.16],
      role: "headline",
      originalText: "Primary Value Headline",
      adaptedText: headlineText.slice(0, 48),
      maxChars: 48,
      style: {
        fontRole: "display",
        fontSizeRatio: isTall ? 0.054 : 0.062,
        fontWeight: "extrabold",
        colorRole: "textLight",
        align: "left",
      },
    },
    {
      id: "subhead",
      type: "text",
      zIndex: 25,
      bbox: productAtTop ? [0.09, 0.71, 0.82, 0.10] : [0.09, 0.33, 0.82, 0.09],
      role: "subhead",
      originalText: "Supporting benefit copy",
      adaptedText: subheadText.slice(0, 85),
      maxChars: 85,
      style: {
        fontRole: "body",
        fontSizeRatio: 0.028,
        fontWeight: "regular",
        colorRole: "textLight",
        align: "left",
      },
    },
    ...(productAssetId
      ? [
          {
            id: "hero_product",
            type: "product_image" as const,
            zIndex: 18,
            bbox: (productAtTop
              ? [0.20, 0.14, 0.60, 0.34]
              : [0.18, 0.44, 0.64, 0.38]) as [number, number, number, number],
            role: "hero_product" as const,
            style: { align: "center" as const },
            selectedAssetId: productAssetId,
          },
        ]
      : []),
    {
      id: "cta_button",
      type: "badge",
      zIndex: 30,
      bbox: [0.24, 0.85, 0.52, 0.085],
      role: "cta",
      originalText: "Shop Now",
      adaptedText: ctaText.slice(0, 24),
      maxChars: 24,
      style: {
        fontRole: "body",
        fontSizeRatio: 0.032,
        fontWeight: "bold",
        colorRole: "accent",
        backgroundColor: brand.palette.accent,
        align: "center",
        borderRadius: 999,
      },
    },
  ];

  return {
    blueprintId,
    format: "static",
    aspectRatio: ref.aspectRatio,
    resolution: { width, height },
    archetype: "hero_benefit_cta_card",
    backgroundMode: "gradient",
    backgroundPrompt: `Minimalist studio backdrop inspired by ${brand.name} with soft directional lighting`,
    scenes: [
      {
        sceneId: "scene_01",
        startMs: 0,
        endMs: 0,
        backgroundColors: [bgPrimary, bgSecondary],
        layers,
      },
    ],
  };
}

function normalizeModelBlueprint(
  rawJson: Record<string, unknown>,
  ref: ReferenceAd,
  brand: BrandProfile,
  blueprintId: string
): CreativeBlueprint {
  const { productAssetId, logoAssetId } = selectBestAssets(brand);
  const rawLayers = Array.isArray(rawJson.layers) ? rawJson.layers : [];
  const bgColorsRaw = Array.isArray(rawJson.backgroundColors)
    ? rawJson.backgroundColors
    : [brand.palette.primary, shiftHexBrightness(brand.palette.primary, 0.7)];

  const bgColors: [string, string] = [
    typeof bgColorsRaw[0] === "string" ? bgColorsRaw[0] : brand.palette.primary,
    typeof bgColorsRaw[1] === "string"
      ? bgColorsRaw[1]
      : shiftHexBrightness(brand.palette.primary, 0.7),
  ];

  const layers: CreativeBlueprint["scenes"][0]["layers"] = rawLayers.map(
    (item, idx) => {
      const l = item as Record<string, unknown>;
      const bboxRaw = Array.isArray(l.bbox) ? l.bbox : [0.1, 0.1, 0.8, 0.15];
      const bbox: [number, number, number, number] = [
        Math.max(0, Math.min(0.95, Number(bboxRaw[0] ?? 0.1))),
        Math.max(0, Math.min(0.95, Number(bboxRaw[1] ?? 0.1))),
        Math.max(0.05, Math.min(1, Number(bboxRaw[2] ?? 0.5))),
        Math.max(0.03, Math.min(1, Number(bboxRaw[3] ?? 0.1))),
      ];
      const type = String(l.type ?? "text") as CreativeBlueprint["scenes"][0]["layers"][0]["type"];
      const styleRaw = (l.style ?? {}) as Record<string, unknown>;

      let selectedAssetId =
        typeof l.selectedAssetId === "string" ? l.selectedAssetId : undefined;
      if (type === "product_image") {
        const exists = brand.assets.some((a) => a.assetId === selectedAssetId);
        if (!exists) selectedAssetId = productAssetId;
      }
      if (type === "logo") {
        const exists = brand.assets.some((a) => a.assetId === selectedAssetId);
        if (!exists) selectedAssetId = logoAssetId;
      }

      return {
        id: typeof l.id === "string" ? l.id : `layer_${idx + 1}`,
        type,
        zIndex: Number(l.zIndex ?? (idx + 1) * 10),
        bbox,
        role: typeof l.role === "string" ? (l.role as CreativeBlueprint["scenes"][0]["layers"][0]["role"]) : undefined,
        originalText: typeof l.originalText === "string" ? l.originalText : undefined,
        adaptedText: typeof l.adaptedText === "string" ? l.adaptedText : undefined,
        maxChars: typeof l.maxChars === "number" ? l.maxChars : 60,
        style: {
          fontRole: styleRaw.fontRole === "display" ? "display" : "body",
          fontSizeRatio:
            typeof styleRaw.fontSizeRatio === "number"
              ? styleRaw.fontSizeRatio
              : 0.04,
          fontWeight:
            styleRaw.fontWeight === "extrabold" || styleRaw.fontWeight === "bold"
              ? styleRaw.fontWeight
              : "regular",
          colorRole: (styleRaw.colorRole as keyof BrandProfile["palette"]) ?? "textLight",
          backgroundColor:
            typeof styleRaw.backgroundColor === "string"
              ? styleRaw.backgroundColor
              : undefined,
          align:
            styleRaw.align === "center" || styleRaw.align === "right"
              ? styleRaw.align
              : "left",
          borderRadius:
            typeof styleRaw.borderRadius === "number" ? styleRaw.borderRadius : 16,
          opacity: typeof styleRaw.opacity === "number" ? styleRaw.opacity : 1,
        },
        selectedAssetId,
      };
    }
  );

  // Enforce readable contrast on text & badge layers
  for (const layer of layers) {
    if (layer.type === "badge") {
      const bg = layer.style.backgroundColor || brand.palette.accent;
      layer.style.backgroundColor = bg;
      layer.style.resolvedColor = pickReadableTextColor(bg, brand.palette).color;
    } else if (layer.type === "text") {
      const preferred =
        layer.style.colorRole && brand.palette[layer.style.colorRole]
          ? brand.palette[layer.style.colorRole]
          : brand.palette.textLight;
      layer.style.resolvedColor = pickReadableTextColor(
        bgColors[0],
        brand.palette,
        preferred
      ).color;
    }
  }

  return {
    blueprintId,
    format: "static",
    aspectRatio: ref.aspectRatio,
    resolution: { width: ref.width, height: ref.height },
    archetype:
      typeof rawJson.archetype === "string"
        ? rawJson.archetype
        : "adapted_reference",
    backgroundMode:
      rawJson.backgroundMode === "generated_scene" ||
      rawJson.backgroundMode === "solid"
        ? rawJson.backgroundMode
        : "gradient",
    backgroundPrompt:
      typeof rawJson.backgroundPrompt === "string"
        ? rawJson.backgroundPrompt
        : `Clean studio background for ${brand.name}`,
    scenes: [
      {
        sceneId: "scene_01",
        startMs: 0,
        endMs: 0,
        backgroundColors: bgColors,
        layers,
      },
    ],
  };
}

async function callGeminiBlueprint(
  settings: AppSettings,
  ref: ReferenceAd,
  refImagePath: string,
  brand: BrandProfile,
  blueprintId: string
): Promise<SynthesisPlanResult> {
  const imageBytes = fs.readFileSync(refImagePath).toString("base64");
  const compactBrand = {
    name: brand.name,
    tagline: brand.tagline,
    voice: brand.voice,
    valueProps: brand.valueProps,
    ctaDefault: brand.ctaDefault,
    palette: brand.palette,
    assets: brand.assets.map((a) => ({
      assetId: a.assetId,
      kind: a.kind,
      label: a.label,
      variant: a.variant,
    })),
  };

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    settings.geminiVisionModel
  )}:generateContent?key=${encodeURIComponent(settings.geminiApiKey)}`;

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            {
              text: `${BLUEPRINT_INSTRUCTIONS}\n\nTarget BrandProfile:\n${JSON.stringify(
                compactBrand
              )}`,
            },
            {
              inline_data: {
                mime_type: ref.mimeType || "image/png",
                data: imageBytes,
              },
            },
          ],
        },
      ],
      generationConfig: {
        response_mime_type: "application/json",
        temperature: 0.35,
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gemini API error (${res.status}): ${errText.slice(0, 220)}`);
  }

  const payload = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const text = payload.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error("Gemini returned empty blueprint response");

  const parsed = extractJsonObject(text);
  const blueprint = normalizeModelBlueprint(parsed, ref, brand, blueprintId);
  let providerUsed = `api:${settings.geminiVisionModel}`;

  // Optional generated background plate via Imagen API
  let backgroundBuffer: Buffer | undefined;
  if (
    blueprint.backgroundMode === "generated_scene" &&
    settings.geminiImageModel
  ) {
    try {
      const imgUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        settings.geminiImageModel
      )}:predict?key=${encodeURIComponent(settings.geminiApiKey)}`;
      const imgRes = await fetch(imgUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          instances: [{ prompt: blueprint.backgroundPrompt }],
          parameters: {
            sampleCount: 1,
            aspectRatio: ["1:1", "3:4", "4:3", "9:16", "16:9"].includes(
              ref.aspectRatio
            )
              ? ref.aspectRatio
              : "1:1",
          },
        }),
      });
      if (imgRes.ok) {
        const imgJson = (await imgRes.json()) as {
          predictions?: Array<{ bytesBase64Encoded?: string }>;
        };
        const b64 = imgJson.predictions?.[0]?.bytesBase64Encoded;
        if (b64) {
          backgroundBuffer = Buffer.from(b64, "base64");
          providerUsed += ` + ${settings.geminiImageModel}`;
        }
      }
    } catch {
      // Non-fatal: falls back to clean studio gradient background
    }
  }

  return { blueprint, providerUsed, backgroundBuffer };
}

async function callOllamaBlueprint(
  settings: AppSettings,
  ref: ReferenceAd,
  refImagePath: string,
  brand: BrandProfile,
  blueprintId: string
): Promise<SynthesisPlanResult> {
  const imageBytes = fs.readFileSync(refImagePath).toString("base64");
  const endpoint = `${settings.localOllamaUrl.replace(/\/$/, "")}/api/chat`;
  const compactBrand = {
    name: brand.name,
    tagline: brand.tagline,
    voice: brand.voice,
    valueProps: brand.valueProps,
    ctaDefault: brand.ctaDefault,
    palette: brand.palette,
    assets: brand.assets.map((a) => ({
      assetId: a.assetId,
      kind: a.kind,
      label: a.label,
    })),
  };

  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: settings.localVisionModel,
      stream: false,
      format: "json",
      messages: [
        {
          role: "user",
          content: `${BLUEPRINT_INSTRUCTIONS}\n\nTarget BrandProfile:\n${JSON.stringify(
            compactBrand
          )}`,
          images: [imageBytes],
        },
      ],
    }),
  });

  if (!res.ok) {
    throw new Error(`Ollama returned ${res.status}`);
  }
  const payload = (await res.json()) as { message?: { content?: string } };
  const content = payload.message?.content;
  if (!content) throw new Error("Empty Ollama response");

  const parsed = extractJsonObject(content);
  const blueprint = normalizeModelBlueprint(parsed, ref, brand, blueprintId);
  return {
    blueprint,
    providerUsed: `local:ollama(${settings.localVisionModel})`,
  };
}

export async function generateSynthesisPlan(options: {
  mode: ExecutionMode;
  settings: AppSettings;
  ref: ReferenceAd;
  refImagePath: string;
  brand: BrandProfile;
  blueprintId: string;
  bgOutputPath: string;
}): Promise<SynthesisPlanResult> {
  const { mode, settings, ref, refImagePath, brand, blueprintId, bgOutputPath } =
    options;

  let result: SynthesisPlanResult;

  if (mode === "api") {
    if (settings.geminiApiKey.trim()) {
      try {
        result = await callGeminiBlueprint(
          settings,
          ref,
          refImagePath,
          brand,
          blueprintId
        );
      } catch (err) {
        const bp = await buildHeuristicBlueprint(
          ref,
          refImagePath,
          brand,
          blueprintId
        );
        const msg = err instanceof Error ? err.message : "API error";
        result = {
          blueprint: bp,
          providerUsed: `api-fallback-local (${msg.slice(0, 60)})`,
        };
      }
    } else {
      const bp = await buildHeuristicBlueprint(
        ref,
        refImagePath,
        brand,
        blueprintId
      );
      result = {
        blueprint: bp,
        providerUsed: "api-unconfigured -> heuristic-studio",
      };
    }
  } else {
    // Local Mode: try local Ollama Vision first, fall back gracefully to local heuristic engine
    try {
      result = await callOllamaBlueprint(
        settings,
        ref,
        refImagePath,
        brand,
        blueprintId
      );
    } catch {
      const bp = await buildHeuristicBlueprint(
        ref,
        refImagePath,
        brand,
        blueprintId
      );
      result = {
        blueprint: bp,
        providerUsed: "local:procedural-studio",
      };
    }
  }

  // Ensure background image file exists cleanly on disk
  const scene = result.blueprint.scenes[0];
  if (result.backgroundBuffer) {
    await sharp(result.backgroundBuffer)
      .resize(
        result.blueprint.resolution.width,
        result.blueprint.resolution.height,
        { fit: "cover" }
      )
      .png()
      .toFile(bgOutputPath);
  } else {
    await generateStudioBackgroundPng({
      width: result.blueprint.resolution.width,
      height: result.blueprint.resolution.height,
      primaryHex: scene.backgroundColors[0] || brand.palette.primary,
      secondaryHex: scene.backgroundColors[1] || brand.palette.secondary,
      accentHex: brand.palette.accent,
      outputPath: bgOutputPath,
    });
  }

  scene.backgroundRelativePath = path.basename(bgOutputPath);
  return result;
}
