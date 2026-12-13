import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import type {
  AppSettings,
  BlueprintLayer,
  BlueprintScene,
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
  backgroundBuffers: Array<Buffer | undefined>;
}

const SINGLE_BLUEPRINT_INSTRUCTIONS = `You are a senior performance creative director & layout engineer.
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

const CAROUSEL_BLUEPRINT_INSTRUCTIONS = `You are a senior performance creative director & layout engineer.
Given an ordered sequence of carousel reference ad slides (Slide 1..N) and a target BrandProfile JSON:
1. Analyze every slide's layout hierarchy and the overall carousel narrative arc (e.g., hook cover -> problem/benefit slides -> social proof -> CTA closer).
2. Produce a cohesive multi-scene CreativeBlueprint JSON with EXACTLY one scene per input slide, matching the reference resolution & aspect ratio.
3. Maintain a unified brand visual theme across slides while adapting each slide's copy from brand.valueProps, voice, tagline, and ctaDefault.
4. Choose valid assetIds from brand.assets for product_image and logo layers.
5. Return ONLY valid JSON matching this schema:
{
  "archetype": "carousel_narrative",
  "backgroundMode": "gradient" | "solid" | "generated_scene",
  "backgroundPrompt": "clean cohesive studio theme prompt with NO text, NO logos, NO products",
  "scenes": [
    {
      "sceneId": "scene_01",
      "slideRole": "hook_cover" | "benefit_callout" | "social_proof" | "cta_closer",
      "backgroundPrompt": "slide-specific clean visual scene prompt",
      "backgroundColors": ["#HEX1", "#HEX2"],
      "layers": [ ...same layer schema... ]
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

function selectBestAssets(
  brand: BrandProfile,
  slideIdx = 0
): {
  productAssetId?: string;
  logoAssetId?: string;
} {
  const products = brand.assets.filter((a) => a.kind === "product_cutout");
  const product = products.length
    ? products[slideIdx % products.length]
    : undefined;
  const logo =
    brand.assets.find((a) => a.kind === "logo" && a.variant === "light_bg") ??
    brand.assets.find((a) => a.kind === "logo");
  return {
    productAssetId: product?.assetId,
    logoAssetId: logo?.assetId,
  };
}

async function buildHeuristicScene(options: {
  slidePath: string;
  slideIdx: number;
  totalSlides: number;
  fallbackW: number;
  fallbackH: number;
  brand: BrandProfile;
}): Promise<BlueprintScene> {
  const { slidePath, slideIdx, totalSlides, fallbackW, fallbackH, brand } =
    options;
  const meta = await sharp(slidePath).metadata();
  const width = meta.width ?? fallbackW;
  const height = meta.height ?? fallbackH;
  const isTall = height / Math.max(1, width) > 1.25;

  const halfH = Math.max(1, Math.floor(height / 2));
  const [topStats, bottomStats] = await Promise.all([
    sharp(slidePath)
      .extract({ left: 0, top: 0, width, height: halfH })
      .stats(),
    sharp(slidePath)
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

  const { productAssetId, logoAssetId } = selectBestAssets(brand, slideIdx);
  const isCarousel = totalSlides > 1;
  const isFirst = slideIdx === 0;
  const isLast = slideIdx === totalSlides - 1;

  // Alternate tonal balance gently across carousel slides for visual rhythm
  const basePrimary =
    isCarousel && slideIdx % 2 === 1
      ? shiftHexBrightness(brand.palette.primary, 0.86)
      : brand.palette.primary;
  const bgPrimary = basePrimary;
  const bgSecondary = shiftHexBrightness(basePrimary, 0.68);

  const slideRole = !isCarousel
    ? "static_hero"
    : isFirst
    ? "hook_cover"
    : isLast
    ? "cta_closer"
    : `benefit_slide_${slideIdx}`;

  const valueProps = brand.valueProps.length
    ? brand.valueProps
    : [brand.tagline || `${brand.name} — Crafted Better`];

  let headlineText =
    valueProps[0] || brand.tagline || `${brand.name} — Crafted Better`;
  let subheadText =
    valueProps[1] ||
    brand.tagline ||
    "Designed for everyday performance and lasting quality.";
  let badgeText = valueProps[2] || "BEST SELLER";
  let ctaText = brand.ctaDefault || "Shop Now";

  if (isCarousel) {
    if (isFirst) {
      headlineText =
        valueProps[0] || brand.tagline || `Why ${brand.name} Stands Out`;
      subheadText =
        brand.tagline ||
        valueProps[1] ||
        "Swipe to explore how we deliver real results.";
      badgeText = `SLIDE 1/${totalSlides}`;
      ctaText = "Swipe to Explore →";
    } else if (isLast) {
      headlineText = brand.tagline || `Upgrade with ${brand.name}`;
      subheadText =
        valueProps[0] ||
        "Trusted quality, clean ingredients, and fast shipping.";
      badgeText = "LIMITED OFFER";
      ctaText = brand.ctaDefault || "Shop Now";
    } else {
      const propIdx = slideIdx % valueProps.length;
      headlineText = valueProps[propIdx] || `Reason #${slideIdx + 1}`;
      subheadText =
        brand.voice ||
        valueProps[(propIdx + 1) % valueProps.length] ||
        "Built for daily performance.";
      badgeText = `0${slideIdx + 1} / BENEFIT`;
      ctaText = "Keep Swiping →";
    }
  }

  const productAtTop = topMean > bottomMean && !isTall;

  const layers: BlueprintLayer[] = [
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
    sceneId: `scene_${String(slideIdx + 1).padStart(2, "0")}`,
    slideRole,
    startMs: 0,
    endMs: 0,
    backgroundPrompt: `Minimalist studio backdrop inspired by ${brand.name} (slide ${slideIdx + 1})`,
    backgroundColors: [bgPrimary, bgSecondary],
    layers,
  };
}

async function buildHeuristicBlueprint(
  ref: ReferenceAd,
  slidePaths: string[],
  brand: BrandProfile,
  blueprintId: string
): Promise<CreativeBlueprint> {
  const firstMeta = await sharp(slidePaths[0]).metadata();
  const width = firstMeta.width ?? ref.width ?? 1080;
  const height = firstMeta.height ?? ref.height ?? 1080;

  const scenes: BlueprintScene[] = [];
  for (let i = 0; i < slidePaths.length; i++) {
    scenes.push(
      await buildHeuristicScene({
        slidePath: slidePaths[i],
        slideIdx: i,
        totalSlides: slidePaths.length,
        fallbackW: width,
        fallbackH: height,
        brand,
      })
    );
  }

  const isCarousel = slidePaths.length > 1;
  return {
    blueprintId,
    format: isCarousel ? "carousel" : "static",
    aspectRatio: ref.aspectRatio,
    resolution: { width, height },
    archetype: isCarousel ? "carousel_narrative_arc" : "hero_benefit_cta_card",
    backgroundMode: "gradient",
    backgroundPrompt: `Minimalist studio backdrop inspired by ${brand.name} with soft directional lighting`,
    scenes,
  };
}

function normalizeLayers(
  rawLayers: unknown[],
  brand: BrandProfile,
  bgHex: string,
  slideIdx: number
): BlueprintLayer[] {
  const { productAssetId, logoAssetId } = selectBestAssets(brand, slideIdx);

  const layers: BlueprintLayer[] = rawLayers.map((item, idx) => {
    const l = (item ?? {}) as Record<string, unknown>;
    const bboxRaw = Array.isArray(l.bbox) ? l.bbox : [0.1, 0.1, 0.8, 0.15];
    const bbox: [number, number, number, number] = [
      Math.max(0, Math.min(0.95, Number(bboxRaw[0] ?? 0.1))),
      Math.max(0, Math.min(0.95, Number(bboxRaw[1] ?? 0.1))),
      Math.max(0.05, Math.min(1, Number(bboxRaw[2] ?? 0.5))),
      Math.max(0.03, Math.min(1, Number(bboxRaw[3] ?? 0.1))),
    ];
    const type = String(l.type ?? "text") as BlueprintLayer["type"];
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
      role:
        typeof l.role === "string"
          ? (l.role as BlueprintLayer["role"])
          : undefined,
      originalText:
        typeof l.originalText === "string" ? l.originalText : undefined,
      adaptedText:
        typeof l.adaptedText === "string" ? l.adaptedText : undefined,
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
        colorRole:
          (styleRaw.colorRole as keyof BrandProfile["palette"]) ?? "textLight",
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
  });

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
        bgHex,
        brand.palette,
        preferred
      ).color;
    }
  }

  return layers;
}

function normalizeModelBlueprint(
  rawJson: Record<string, unknown>,
  ref: ReferenceAd,
  brand: BrandProfile,
  blueprintId: string,
  expectedSlideCount: number
): CreativeBlueprint {
  const rawScenes = Array.isArray(rawJson.scenes) ? rawJson.scenes : null;
  const fallbackBg: [string, string] = [
    brand.palette.primary,
    shiftHexBrightness(brand.palette.primary, 0.7),
  ];

  let scenes: BlueprintScene[];

  if (rawScenes && rawScenes.length > 0) {
    scenes = rawScenes.map((s, idx) => {
      const sc = (s ?? {}) as Record<string, unknown>;
      const bgRaw = Array.isArray(sc.backgroundColors)
        ? sc.backgroundColors
        : fallbackBg;
      const bgColors: [string, string] = [
        typeof bgRaw[0] === "string" ? bgRaw[0] : fallbackBg[0],
        typeof bgRaw[1] === "string" ? bgRaw[1] : fallbackBg[1],
      ];
      const rawLayers = Array.isArray(sc.layers) ? sc.layers : [];
      return {
        sceneId:
          typeof sc.sceneId === "string"
            ? sc.sceneId
            : `scene_${String(idx + 1).padStart(2, "0")}`,
        slideRole: typeof sc.slideRole === "string" ? sc.slideRole : undefined,
        startMs: 0,
        endMs: 0,
        backgroundPrompt:
          typeof sc.backgroundPrompt === "string"
            ? sc.backgroundPrompt
            : undefined,
        backgroundColors: bgColors,
        layers: normalizeLayers(rawLayers, brand, bgColors[0], idx),
      };
    });
  } else {
    const rawLayers = Array.isArray(rawJson.layers) ? rawJson.layers : [];
    const bgRaw = Array.isArray(rawJson.backgroundColors)
      ? rawJson.backgroundColors
      : fallbackBg;
    const bgColors: [string, string] = [
      typeof bgRaw[0] === "string" ? bgRaw[0] : fallbackBg[0],
      typeof bgRaw[1] === "string" ? bgRaw[1] : fallbackBg[1],
    ];
    scenes = [
      {
        sceneId: "scene_01",
        slideRole: expectedSlideCount > 1 ? "hook_cover" : "static_hero",
        startMs: 0,
        endMs: 0,
        backgroundColors: bgColors,
        layers: normalizeLayers(rawLayers, brand, bgColors[0], 0),
      },
    ];
  }

  const isCarousel = expectedSlideCount > 1 || scenes.length > 1;
  return {
    blueprintId,
    format: isCarousel ? "carousel" : "static",
    aspectRatio: ref.aspectRatio,
    resolution: { width: ref.width, height: ref.height },
    archetype:
      typeof rawJson.archetype === "string"
        ? rawJson.archetype
        : isCarousel
        ? "carousel_narrative_arc"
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
    scenes,
  };
}

async function generateImagenPlate(
  settings: AppSettings,
  prompt: string,
  aspectRatio: string
): Promise<Buffer | undefined> {
  if (!settings.geminiImageModel || !settings.geminiApiKey.trim()) return undefined;
  try {
    const imgUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      settings.geminiImageModel
    )}:predict?key=${encodeURIComponent(settings.geminiApiKey)}`;
    const imgRes = await fetch(imgUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        instances: [{ prompt }],
        parameters: {
          sampleCount: 1,
          aspectRatio: ["1:1", "3:4", "4:3", "9:16", "16:9"].includes(aspectRatio)
            ? aspectRatio
            : "1:1",
        },
      }),
    });
    if (!imgRes.ok) return undefined;
    const imgJson = (await imgRes.json()) as {
      predictions?: Array<{ bytesBase64Encoded?: string }>;
    };
    const b64 = imgJson.predictions?.[0]?.bytesBase64Encoded;
    return b64 ? Buffer.from(b64, "base64") : undefined;
  } catch {
    return undefined;
  }
}

async function callGeminiBlueprint(
  settings: AppSettings,
  ref: ReferenceAd,
  slidePaths: string[],
  brand: BrandProfile,
  blueprintId: string
): Promise<SynthesisPlanResult> {
  const isCarousel = slidePaths.length > 1;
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

  const parts: Array<Record<string, unknown>> = [
    {
      text: `${
        isCarousel ? CAROUSEL_BLUEPRINT_INSTRUCTIONS : SINGLE_BLUEPRINT_INSTRUCTIONS
      }\n\nTarget BrandProfile:\n${JSON.stringify(compactBrand)}`,
    },
  ];

  slidePaths.forEach((slidePath, idx) => {
    const slideMime = ref.slides?.[idx]?.mimeType || ref.mimeType || "image/png";
    if (isCarousel) {
      parts.push({ text: `Reference Slide ${idx + 1} of ${slidePaths.length}:` });
    }
    parts.push({
      inline_data: {
        mime_type: slideMime,
        data: fs.readFileSync(slidePath).toString("base64"),
      },
    });
  });

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    settings.geminiVisionModel
  )}:generateContent?key=${encodeURIComponent(settings.geminiApiKey)}`;

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ parts }],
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
  const blueprint = normalizeModelBlueprint(
    parsed,
    ref,
    brand,
    blueprintId,
    slidePaths.length
  );
  let providerUsed = `api:${settings.geminiVisionModel}`;

  const backgroundBuffers: Array<Buffer | undefined> = [];
  if (blueprint.backgroundMode === "generated_scene" && settings.geminiImageModel) {
    for (const scene of blueprint.scenes) {
      const buf = await generateImagenPlate(
        settings,
        scene.backgroundPrompt || blueprint.backgroundPrompt,
        ref.aspectRatio
      );
      backgroundBuffers.push(buf);
    }
    if (backgroundBuffers.some(Boolean)) {
      providerUsed += ` + ${settings.geminiImageModel}`;
    }
  }

  return { blueprint, providerUsed, backgroundBuffers };
}

async function callOllamaBlueprint(
  settings: AppSettings,
  ref: ReferenceAd,
  slidePaths: string[],
  brand: BrandProfile,
  blueprintId: string
): Promise<SynthesisPlanResult> {
  const isCarousel = slidePaths.length > 1;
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

  const images = slidePaths.map((p) => fs.readFileSync(p).toString("base64"));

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
          content: `${
            isCarousel
              ? CAROUSEL_BLUEPRINT_INSTRUCTIONS
              : SINGLE_BLUEPRINT_INSTRUCTIONS
          }\n\nTarget BrandProfile:\n${JSON.stringify(compactBrand)}`,
          images,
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
  const blueprint = normalizeModelBlueprint(
    parsed,
    ref,
    brand,
    blueprintId,
    slidePaths.length
  );
  return {
    blueprint,
    providerUsed: `local:ollama(${settings.localVisionModel})`,
    backgroundBuffers: [],
  };
}

export async function generateSynthesisPlan(options: {
  mode: ExecutionMode;
  settings: AppSettings;
  ref: ReferenceAd;
  refImagePath: string;
  slideImagePaths?: string[];
  brand: BrandProfile;
  blueprintId: string;
  draftDir: string;
}): Promise<SynthesisPlanResult & { bgOutputPaths: string[] }> {
  const { mode, settings, ref, refImagePath, brand, blueprintId, draftDir } =
    options;
  const slidePaths =
    options.slideImagePaths && options.slideImagePaths.length > 0
      ? options.slideImagePaths
      : [refImagePath];

  let result: SynthesisPlanResult;

  if (mode === "api") {
    if (settings.geminiApiKey.trim()) {
      try {
        result = await callGeminiBlueprint(
          settings,
          ref,
          slidePaths,
          brand,
          blueprintId
        );
      } catch (err) {
        const bp = await buildHeuristicBlueprint(
          ref,
          slidePaths,
          brand,
          blueprintId
        );
        const msg = err instanceof Error ? err.message : "API error";
        result = {
          blueprint: bp,
          providerUsed: `api-fallback-local (${msg.slice(0, 60)})`,
          backgroundBuffers: [],
        };
      }
    } else {
      const bp = await buildHeuristicBlueprint(
        ref,
        slidePaths,
        brand,
        blueprintId
      );
      result = {
        blueprint: bp,
        providerUsed: "api-unconfigured -> heuristic-studio",
        backgroundBuffers: [],
      };
    }
  } else {
    try {
      result = await callOllamaBlueprint(
        settings,
        ref,
        slidePaths,
        brand,
        blueprintId
      );
    } catch {
      const bp = await buildHeuristicBlueprint(
        ref,
        slidePaths,
        brand,
        blueprintId
      );
      result = {
        blueprint: bp,
        providerUsed: "local:procedural-studio",
        backgroundBuffers: [],
      };
    }
  }

  // Ensure every scene has a clean background PNG on disk
  const bgOutputPaths: string[] = [];
  for (let i = 0; i < result.blueprint.scenes.length; i++) {
    const scene = result.blueprint.scenes[i];
    const filename =
      result.blueprint.scenes.length === 1
        ? "bg_plate.png"
        : `bg_plate_${String(i + 1).padStart(2, "0")}.png`;
    const bgOutPath = path.join(draftDir, filename);
    const maybeBuf = result.backgroundBuffers[i];

    if (maybeBuf) {
      await sharp(maybeBuf)
        .resize(
          result.blueprint.resolution.width,
          result.blueprint.resolution.height,
          { fit: "cover" }
        )
        .png()
        .toFile(bgOutPath);
    } else {
      await generateStudioBackgroundPng({
        width: result.blueprint.resolution.width,
        height: result.blueprint.resolution.height,
        primaryHex: scene.backgroundColors[0] || brand.palette.primary,
        secondaryHex: scene.backgroundColors[1] || brand.palette.secondary,
        accentHex: brand.palette.accent,
        outputPath: bgOutPath,
      });
    }

    scene.backgroundRelativePath = filename;
    bgOutputPaths.push(bgOutPath);
  }

  return { ...result, bgOutputPaths };
}
