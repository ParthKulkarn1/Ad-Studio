import type { AdSourceType, AppSettings } from "../types";

export interface CrawlQuery {
  source: "meta_library" | "tiktok_center" | "google_transparency";
  query: string;
  country: string;
  format: "all" | "static" | "carousel";
  activeOnly?: boolean;
  limit?: number;
}

export interface DiscoveredAdCandidate {
  externalId: string;
  title: string;
  sourceType: AdSourceType;
  sourceUrl?: string;
  format: "static" | "carousel";
  advertiserName?: string;
  country?: string;
  adStartDate?: string;
  daysActive?: number;
  nicheTags: string[];
  imageUrls: string[];
}

export interface ConnectorCrawlResult {
  candidates: DiscoveredAdCandidate[];
  providerNotes: string;
  requiresConfig?: boolean;
}

export interface AdSourceConnector {
  readonly sourceType: AdSourceType;
  readonly displayName: string;
  isConfigured(settings: AppSettings): boolean;
  crawl(
    query: CrawlQuery,
    settings: AppSettings
  ): Promise<ConnectorCrawlResult>;
}
