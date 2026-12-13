import { randomUUID } from "node:crypto";
import path from "node:path";
import { generateSynthesisPlan } from "../ai/provider";
import {
  buildStaticExportBundle,
  type ExportBundleResult,
} from "../exporter/static-exporter";
import { generateStudioBackgroundPng } from "../image-tools";
import { getDraftDir, getReferenceDir, resolveSafeSubpath } from "../paths";
import { getBrand, getDraft, getReference, getSettings, saveDraft } from "../store";
import type {
  DraftArtifacts,
  DraftRecord,
  ExecutionMode,
  ExportFormatChoice,
} from "../types";

function mapExportArtifacts(
  draftDir: string,
  exported: ExportBundleResult
): DraftArtifacts {
  return {
    previewPng: path.relative(draftDir, exported.previewPngPath),
    editableSvg: exported.editableSvgPath
      ? path.relative(draftDir, exported.editableSvgPath)
      : undefined,
    editablePsd: exported.editablePsdPath
      ? path.relative(draftDir, exported.editablePsdPath)
      : undefined,
    slideArtifacts: exported.slideResults.map((s) => ({
      sceneId: s.sceneId,
      slideIndex: s.slideIndex,
      previewPng: path.relative(draftDir, s.previewPngPath),
      editableSvg: s.editableSvgPath
        ? path.relative(draftDir, s.editableSvgPath)
        : undefined,
      editablePsd: s.editablePsdPath
        ? path.relative(draftDir, s.editablePsdPath)
        : undefined,
    })),
    bundleDir: path.relative(draftDir, exported.bundleDir),
    zipPath: path.relative(draftDir, exported.zipPath),
  };
}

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
    statusMessage: `Deconstructing ${ref.format} reference using ${executionMode.toUpperCase()} mode...`,
    warnings: [],
    artifacts: {},
    createdAt: now,
    updatedAt: now,
  });

  try {
    const draftDir = getDraftDir(draftId);
    const refDir = getReferenceDir(ref.refId);
    const slideImagePaths = ref.slides?.length
      ? ref.slides.map((s) => resolveSafeSubpath(refDir, s.relativePath))
      : [resolveSafeSubpath(refDir, ref.relativePath)];
    const refImagePath = slideImagePaths[0];

    draft = saveDraft({
      ...draft,
      status: "adapting",
      progress: 45,
      statusMessage:
        slideImagePaths.length > 1
          ? `Adapting ${slideImagePaths.length} carousel slides, copy slots, and brand colors...`
          : "Adapting layout, copy slots, and brand colors...",
    });

    const plan = await generateSynthesisPlan({
      mode: executionMode,
      settings,
      ref,
      refImagePath,
      slideImagePaths,
      brand,
      blueprintId: `bp_${draftId}`,
      draftDir,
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
      bgPngPaths: plan.bgOutputPaths,
      exportChoice,
    });

    draft = saveDraft({
      ...draft,
      status: "completed",
      progress: 100,
      statusMessage:
        plan.blueprint.scenes.length > 1
          ? `${plan.blueprint.scenes.length}-slide carousel draft ready for review and export.`
          : "Draft ready for review and export.",
      warnings: exported.warnings,
      artifacts: mapExportArtifacts(draftDir, exported),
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

export async function runBatchDraftGeneration(options: {
  brandId: string;
  refIds: string[];
  executionMode?: ExecutionMode;
  exportChoice?: ExportFormatChoice;
}): Promise<DraftRecord[]> {
  const drafts: DraftRecord[] = [];
  for (const refId of options.refIds) {
    const draft = await runDraftGeneration({
      brandId: options.brandId,
      refId,
      executionMode: options.executionMode,
      exportChoice: options.exportChoice,
    });
    drafts.push(draft);
  }
  return drafts;
}

export async function regenerateDraftPart(options: {
  draftId: string;
  action: "swap_product" | "update_copy" | "regenerate_bg" | "switch_export";
  sceneIndex?: number;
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
  const blueprint = structuredClone(existing.blueprint);
  const targetIdx = Math.max(
    0,
    Math.min(blueprint.scenes.length - 1, options.sceneIndex ?? 0)
  );
  const scene = blueprint.scenes[targetIdx];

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
    const bgFile =
      scene.backgroundRelativePath ||
      (blueprint.scenes.length === 1
        ? "bg_plate.png"
        : `bg_plate_${String(targetIdx + 1).padStart(2, "0")}.png`);
    const bgOutputPath = resolveSafeSubpath(draftDir, bgFile);
    await generateStudioBackgroundPng({
      width: blueprint.resolution.width,
      height: blueprint.resolution.height,
      primaryHex: scene.backgroundColors[0],
      secondaryHex: brand.palette.secondary,
      accentHex: brand.palette.accent,
      outputPath: bgOutputPath,
    });
    scene.backgroundRelativePath = bgFile;
  }

  const bgPngPaths = blueprint.scenes.map((sc, i) => {
    const rel =
      sc.backgroundRelativePath ||
      (blueprint.scenes.length === 1
        ? "bg_plate.png"
        : `bg_plate_${String(i + 1).padStart(2, "0")}.png`);
    return resolveSafeSubpath(draftDir, rel);
  });

  const exportChoice = options.exportChoice ?? existing.exportChoice;
  const exported = await buildStaticExportBundle({
    draftDir,
    blueprint,
    brand,
    bgPngPaths,
    exportChoice,
  });

  return saveDraft({
    ...existing,
    exportChoice,
    blueprint,
    warnings: exported.warnings,
    status: "completed",
    statusMessage: "Draft updated and re-packaged.",
    artifacts: mapExportArtifacts(draftDir, exported),
  });
}
