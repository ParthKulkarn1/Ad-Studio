import type { AppSettings, ExecutionMode, ReferenceAd } from "../types";
import type { AdSourceConnector, CrawlQuery } from "./base";
import { GoogleTransparencyConnector } from "./google-transparency";
import { ingestReferenceAd, type IngestSlideInput } from "./ingest";
import { MetaAdLibraryConnector } from "./meta-library";
import { TikTokCreativeConnector } from "./tiktok-center";
import { extFromMime, fetchImageBytes } from "./url-extractor";

const CONNECTORS: Record<CrawlQuery["source"], AdSourceConnector> = {
  meta_library: new MetaAdLibraryConnector(),
  tiktok_center: new TikTokCreativeConnector(),
  google_transparency: new GoogleTransparencyConnector(),
};

export function getConnector(source: CrawlQuery["source"]): AdSourceConnector {
  return CONNECTORS[source];
}

export function listConnectorStatus(settings: AppSettings) {
  return Object.values(CONNECTORS).map((c) => ({
    sourceType: c.sourceType,
    displayName: c.displayName,
    configured: c.isConfigured(settings),
  }));
}

export interface CrawlAndIngestSummary {
  ingested: ReferenceAd[];
  skippedDuplicates: Array<{ title: string; duplicateOfId: string; similarity: number }>;
  failedCount: number;
  requiresConfig: boolean;
  providerNotes: string;
}

export async function runCrawlAndIngest(options: {
  query: CrawlQuery;
  settings: AppSettings;
  executionMode?: ExecutionMode;
}): Promise<CrawlAndIngestSummary> {
  const connector = getConnector(options.query.source);
  const crawlResult = await connector.crawl(options.query, options.settings);

  const ingested: ReferenceAd[] = [];
  const skippedDuplicates: CrawlAndIngestSummary["skippedDuplicates"] = [];
  let failedCount = 0;

  for (const candidate of crawlResult.candidates) {
    try {
      const slides: IngestSlideInput[] = [];
      for (const imgUrl of candidate.imageUrls) {
        const fetched = await fetchImageBytes(imgUrl);
        slides.push({
          bytes: fetched.bytes,
          mimeType: fetched.mimeType,
          ext: extFromMime(fetched.mimeType),
        });
      }
      if (slides.length === 0) {
        failedCount++;
        continue;
      }

      const result = await ingestReferenceAd({
        title: candidate.title,
        sourceType: candidate.sourceType,
        sourceUrl: candidate.sourceUrl,
        nicheTags: candidate.nicheTags,
        advertiserName: candidate.advertiserName,
        country: candidate.country,
        adStartDate: candidate.adStartDate,
        daysActive: candidate.daysActive,
        slides,
        executionMode: options.executionMode,
      });

      if (result.status === "ingested") {
        ingested.push(result.reference);
      } else {
        skippedDuplicates.push({
          title: candidate.title,
          duplicateOfId: result.duplicateOf.refId,
          similarity: result.similarity,
        });
      }
    } catch {
      failedCount++;
    }
  }

  return {
    ingested,
    skippedDuplicates,
    failedCount,
    requiresConfig: Boolean(crawlResult.requiresConfig),
    providerNotes: crawlResult.providerNotes,
  };
}
