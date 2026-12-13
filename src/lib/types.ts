export type ExecutionMode = "api" | "local";
export type ExportFormatChoice = "both" | "psd" | "svg";
export type VideoExportFormatChoice = "both" | "fcpxml" | "otio";

export interface AppSettings {
  executionMode: ExecutionMode;
  apiProvider: "gemini" | "openai_compatible";
  geminiApiKey: string;
  geminiVisionModel: string;
  geminiImageModel: string;
  openaiCompatibleBaseUrl: string;
  openaiCompatibleApiKey: string;
  openaiCompatibleModel: string;
  localOllamaUrl: string;
  localVisionModel: string;
  localTextModel: string;
  localComfyUrl: string;
  defaultStaticExport: ExportFormatChoice;
  defaultVideoExport: VideoExportFormatChoice;
  metaAdLibraryToken: string;
  searchApiKey: string;
}

export type AssetKind = "logo" | "product_cutout" | "font" | "background";

export interface BrandAsset {
  assetId: string;
  kind: AssetKind;
  label: string;
  variant?: "light_bg" | "dark_bg" | "icon_only" | "primary";
  originalFilename: string;
  mimeType: string;
  relativePath: string;
  cutoutRelativePath?: string;
  width?: number;
  height?: number;
  aspectRatio?: number;
  dominantColor?: string;
}

export interface BrandPalette {
  primary: string;
  secondary: string;
  accent: string;
  background: string;
  textDark: string;
  textLight: string;
}

export interface BrandFonts {
  displayFamily: string;
  bodyFamily: string;
  displayFontAssetId?: string;
  bodyFontAssetId?: string;
}

export interface BrandProfile {
  brandId: string;
  name: string;
  tagline: string;
  voice: string;
  valueProps: string[];
  ctaDefault: string;
  palette: BrandPalette;
  fonts: BrandFonts;
  assets: BrandAsset[];
  createdAt: string;
  updatedAt: string;
}

export type AdSourceType =
  | "upload"
  | "url"
  | "meta_library"
  | "tiktok_center"
  | "google_transparency";

export interface ReferenceSlide {
  slideIndex: number;
  relativePath: string;
  mimeType: string;
  width: number;
  height: number;
  pHash?: string;
}

export interface ReferenceAd {
  refId: string;
  title: string;
  sourceType: AdSourceType;
  sourceUrl?: string;
  format: "static" | "carousel" | "video";
  nicheTags: string[];
  advertiserName?: string;
  country?: string;
  adStartDate?: string;
  daysActive?: number;
  longevityScore?: number;
  reproducibilityScore?: number;
  qualityScore?: number;
  scoreReason?: string;
  pHash?: string;
  slides?: ReferenceSlide[];
  relativePath: string;
  mimeType: string;
  width: number;
  height: number;
  aspectRatio: string;
  createdAt: string;
}

export type LayerType =
  | "background"
  | "shape"
  | "product_image"
  | "text"
  | "badge"
  | "logo";

export type LayerRole =
  | "eyebrow"
  | "headline"
  | "subhead"
  | "cta"
  | "badge"
  | "brand_mark"
  | "hero_product"
  | "accent_panel";

export interface LayerStyle {
  fontRole?: "display" | "body";
  fontSizeRatio?: number;
  fontWeight?: "regular" | "bold" | "extrabold";
  colorRole?: keyof BrandPalette;
  resolvedColor?: string;
  backgroundColor?: string;
  align?: "left" | "center" | "right";
  borderRadius?: number;
  opacity?: number;
}

export interface BlueprintLayer {
  id: string;
  type: LayerType;
  zIndex: number;
  bbox: [number, number, number, number];
  role?: LayerRole;
  originalText?: string;
  adaptedText?: string;
  maxChars?: number;
  style: LayerStyle;
  selectedAssetId?: string;
}

export interface BlueprintScene {
  sceneId: string;
  slideRole?: string;
  startMs: number;
  endMs: number;
  backgroundPrompt?: string;
  backgroundColors: [string, string];
  backgroundRelativePath?: string;
  layers: BlueprintLayer[];
}

export interface CreativeBlueprint {
  blueprintId: string;
  format: "static" | "carousel" | "video";
  aspectRatio: string;
  resolution: { width: number; height: number };
  archetype: string;
  backgroundPrompt: string;
  backgroundMode: "gradient" | "solid" | "generated_scene";
  scenes: BlueprintScene[];
}

export interface PreflightWarning {
  severity: "info" | "warning";
  layerId: string;
  message: string;
}

export interface SlideArtifact {
  sceneId: string;
  slideIndex: number;
  previewPng: string;
  editableSvg?: string;
  editablePsd?: string;
}

export interface DraftArtifacts {
  previewPng?: string;
  editableSvg?: string;
  editablePsd?: string;
  slideArtifacts?: SlideArtifact[];
  bundleDir?: string;
  zipPath?: string;
}

export interface DraftRecord {
  draftId: string;
  brandId: string;
  refId: string;
  executionMode: ExecutionMode;
  providerUsed: string;
  exportChoice: ExportFormatChoice;
  status:
    | "pending"
    | "deconstructing"
    | "adapting"
    | "rendering"
    | "packaging"
    | "completed"
    | "failed";
  progress: number;
  statusMessage: string;
  error?: string;
  blueprint?: CreativeBlueprint;
  warnings: PreflightWarning[];
  artifacts: DraftArtifacts;
  createdAt: string;
  updatedAt: string;
}
