import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { computePerceptualHash, inspectImage } from "../image-tools";
import { getReferenceDir, sanitizeId } from "../paths";
import { findDuplicateReference, scoreReferenceCreative } from "../scoring";
import { getSettings, listReferences, saveReference } from "../store";
import type {
  AdSourceType,
  ExecutionMode,
  ReferenceAd,
  ReferenceSlide,
} from "../types";
import { extFromMime } from "./url-extractor";

export interface IngestSlideInput {
  bytes: Buffer;
  mimeType: string;
  ext?: string;
}

export type IngestResult =
  | { status: "ingested"; reference: ReferenceAd }
  | { status: "duplicate"; duplicateOf: ReferenceAd; similarity: number };

export async function ingestReferenceAd(options: {
  title: string;
  sourceType: AdSourceType;
  sourceUrl?: string;
  nicheTags?: string[];
  advertiserName?: string;
  country?: string;
  adStartDate?: string;
  daysActive?: number;
  slides: IngestSlideInput[];
  allowDuplicate?: boolean;
  executionMode?: ExecutionMode;
}): Promise<IngestResult> {
  if (options.slides.length === 0) {
    throw new Error("At least one image slide is required");
  }

  const refId = `ref_${randomUUID().slice(0, 8)}`;
  const refDir = getReferenceDir(refId);
  const now = new Date().toISOString();
  const isCarousel = options.slides.length > 1;
  const settings = getSettings();

  try {
    const savedSlides: ReferenceSlide[] = [];

    for (let i = 0; i < options.slides.length; i++) {
      const slideInput = options.slides[i];
      const ext = slideInput.ext || extFromMime(slideInput.mimeType);
      const filename = isCarousel
        ? `slide_${String(i + 1).padStart(2, "0")}${ext}`
        : `${sanitizeId(refId)}${ext}`;
      const absPath = path.join(refDir, filename);
      fs.writeFileSync(absPath, slideInput.bytes);

      const [info, pHash] = await Promise.all([
        inspectImage(absPath),
        computePerceptualHash(absPath),
      ]);

      savedSlides.push({
        slideIndex: i,
        relativePath: filename,
        mimeType: slideInput.mimeType || "image/png",
        width: info.width,
        height: info.height,
        pHash,
      });
    }

    const primarySlide = savedSlides[0];
    const primaryPath = path.join(refDir, primarySlide.relativePath);

    // Perceptual hash deduplication check against existing Inspiration Pool
    if (!options.allowDuplicate && primarySlide.pHash) {
      const existing = listReferences();
      const dup = findDuplicateReference(primarySlide.pHash, existing);
      if (dup) {
        fs.rmSync(refDir, { recursive: true, force: true });
        return {
          status: "duplicate",
          duplicateOf: dup.duplicateOf,
          similarity: dup.similarity,
        };
      }
    }

    const primaryInfo = await inspectImage(primaryPath);
    const scoreResult = await scoreReferenceCreative({
      filePath: primaryPath,
      mimeType: primarySlide.mimeType,
      settings,
      executionMode: options.executionMode,
      daysActive: options.daysActive,
    });

    const ref: ReferenceAd = {
      refId,
      title: options.title.trim() || (isCarousel ? "Carousel Ad" : "Reference Ad"),
      sourceType: options.sourceType,
      sourceUrl: options.sourceUrl,
      format: isCarousel ? "carousel" : "static",
      nicheTags: options.nicheTags ?? [],
      advertiserName: options.advertiserName,
      country: options.country,
      adStartDate: options.adStartDate,
      daysActive: options.daysActive,
      longevityScore: scoreResult.longevityScore,
      reproducibilityScore: scoreResult.reproducibilityScore,
      qualityScore: scoreResult.qualityScore,
      scoreReason: scoreResult.scoreReason,
      pHash: primarySlide.pHash,
      slides: savedSlides,
      relativePath: primarySlide.relativePath,
      mimeType: primarySlide.mimeType,
      width: primaryInfo.width,
      height: primaryInfo.height,
      aspectRatio: primaryInfo.aspectRatio,
      createdAt: now,
    };

    const saved = saveReference(ref);
    return { status: "ingested", reference: saved };
  } catch (err) {
    if (fs.existsSync(refDir)) {
      fs.rmSync(refDir, { recursive: true, force: true });
    }
    throw err;
  }
}
