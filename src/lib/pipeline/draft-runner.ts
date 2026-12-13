import { randomUUID } from "node:crypto";
import path from "node:path";
import { generateSynthesisPlan } from "../ai/provider";
import { buildStaticExportBundle } from "../exporter/static-exporter";
import { generateStudioBackgroundPng } from "../image-tools";
import { getDraftDir, getReferenceDir, resolveSafeSubpath } from "../paths";
import { getBrand, getDraft, getReference, getSettings, saveDraft } from "../store";
import type {
  DraftRecord,
  ExecutionMode,
  ExportFormatChoice,
} from "../types";

export async function runDraftGeneration(options: {
  brandId: string;
  refId: string;
  executionMode?: ExecutionMode;
  exportChoice?: ExportFormatChoice;
}): Promise<DraftRecord> {
  const settings = getSettings();
  const brand = getBrand(options.brandId);
  if (!brand) throw new Error(`Brand not found: ${options.brandId}`);

  const ref = getReference(options.refId);
  if (!ref) throw new Error(`Reference ad not found: ${options.refId}`);

  const executionMode = options.executionMode ?? settings.executionMode;
  const exportChoice = options.exportChoice ?? settings.defaultStaticExport;
  const draftId = `draft_${randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();

  let draft: DraftRecord = saveDraft({
    draftId,
    brandId: brand.brandId,
    refId: ref.refId,
    executionMode,
    providerUsed: executionMode,
    exportChoice,
    status: "deconstructing",
    progress: 15,
    statusMessage: `Deconstructing reference ad using ${executionMode.toUpperCase()} mode...`,
    warnings: [],
    artifacts: {},
    createdAt: now,
    updatedAt: now,
  });

  try {
    const draftDir = getDraftDir(draftId);
    const refDir = getReferenceDir(ref.refId);
    const refImagePath = resolveSafeSubpath(refDir, ref.relativePath);
    const bgOutputPath = path.join(draftDir, "bg_plate.png");

    draft = saveDraft({
      ...draft,
      status: "adapting",
      progress: 45,
      statusMessage: "Adapting layout, copy slots, and brand colors...",
    });

    const plan = await generateSynthesisPlan({
      mode: executionMode,
      settings,
      ref,
      refImagePath,
      brand,
      blueprintId: `bp_${draftId}`,
      bgOutputPath,
    });

    draft = saveDraft({
      ...draft,
      providerUsed: plan.providerUsed,
      blueprint: plan.blueprint,
      status: "packaging",
      progress: 75,
      statusMessage: `Rendering preview and packaging (${exportChoice.toUpperCase()})...`,
    });

    const exported = await buildStaticExportBundle({
      draftDir,
      blueprint: plan.blueprint,
      brand,
      bgPngPath: bgOutputPath,
      exportChoice,
    });

    draft = saveDraft({
      ...draft,
      status: "completed",
      progress: 100,
      statusMessage: "Draft ready for review and export.",
      warnings: exported.warnings,
      artifacts: {
        previewPng: path.relative(draftDir, exported.previewPngPath),
        editableSvg: exported.editableSvgPath
          ? path.relative(draftDir, exported.editableSvgPath)
          : undefined,
        editablePsd: exported.editablePsdPath
          ? path.relative(draftDir, exported.editablePsdPath)
          : undefined,
        bundleDir: path.relative(draftDir, exported.bundleDir),
        zipPath: path.relative(draftDir, exported.zipPath),
      },
    });

    return draft;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return saveDraft({
      ...draft,
      status: "failed",
      progress: 100,
      statusMessage: "Draft generation failed.",
      error: message,
    });
  }
}

export async function regenerateDraftPart(options: {
  draftId: string;
  action: "swap_product" | "update_copy" | "regenerate_bg" | "switch_export";
  assetId?: string;
  layerUpdates?: Record<string, string>;
  exportChoice?: ExportFormatChoice;
}): Promise<DraftRecord> {
  const existing = getDraft(options.draftId);
  if (!existing || !existing.blueprint) {
    throw new Error("Draft or blueprint not found");
  }
  const brand = getBrand(existing.brandId);
  if (!brand) throw new Error("Brand not found");

  const draftDir = getDraftDir(existing.draftId);
  const bgOutputPath = path.join(draftDir, "bg_plate.png");
  const blueprint = structuredClone(existing.blueprint);
  const scene = blueprint.scenes[0];

  if (options.action === "swap_product" && options.assetId) {
    for (const layer of scene.layers) {
      if (layer.type === "product_image") {
        layer.selectedAssetId = options.assetId;
      }
    }
  }

  if (options.action === "update_copy" && options.layerUpdates) {
    for (const layer of scene.layers) {
      if (options.layerUpdates[layer.id] !== undefined) {
        layer.adaptedText = options.layerUpdates[layer.id];
      }
    }
  }

  if (options.action === "regenerate_bg") {
    const flipped = scene.backgroundColors[1] || brand.palette.accent;
    const base = scene.backgroundColors[0] || brand.palette.primary;
    scene.backgroundColors = [flipped, base];
    await generateStudioBackgroundPng({
      width: blueprint.resolution.width,
      height: blueprint.resolution.height,
      primaryHex: scene.backgroundColors[0],
      secondaryHex: brand.palette.secondary,
      accentHex: brand.palette.accent,
      outputPath: bgOutputPath,
    });
  }

  const exportChoice = options.exportChoice ?? existing.exportChoice;
  const exported = await buildStaticExportBundle({
    draftDir,
    blueprint,
    brand,
    bgPngPath: bgOutputPath,
    exportChoice,
  });

  return saveDraft({
    ...existing,
    exportChoice,
    blueprint,
    warnings: exported.warnings,
    status: "completed",
    statusMessage: "Draft updated and re-packaged.",
    artifacts: {
      previewPng: path.relative(draftDir, exported.previewPngPath),
      editableSvg: exported.editableSvgPath
        ? path.relative(draftDir, exported.editableSvgPath)
        : undefined,
      editablePsd: exported.editablePsdPath
        ? path.relative(draftDir, exported.editablePsdPath)
        : undefined,
      bundleDir: path.relative(draftDir, exported.bundleDir),
      zipPath: path.relative(draftDir, exported.zipPath),
    },
  });
}
