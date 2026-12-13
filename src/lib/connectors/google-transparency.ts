import type { AppSettings } from "../types";
import type {
  AdSourceConnector,
  ConnectorCrawlResult,
  CrawlQuery,
  DiscoveredAdCandidate,
} from "./base";
import { extractImagesFromPageUrl, safeDaysActive } from "./url-extractor";

interface SearchApiGoogleAdsResponse {
  ads?: Array<{
    id?: string;
    advertiser?: string;
    format?: string;
    first_shown?: string;
    last_shown?: string;
    image_url?: string;
    details_link?: string;
  }>;
  error?: string;
}

export class GoogleTransparencyConnector implements AdSourceConnector {
  readonly sourceType = "google_transparency" as const;
  readonly displayName = "Google Ads Transparency";

  isConfigured(settings: AppSettings): boolean {
    return Boolean(settings.searchApiKey.trim());
  }

  async crawl(
    query: CrawlQuery,
    settings: AppSettings
  ): Promise<ConnectorCrawlResult> {
    const limit = Math.max(1, Math.min(12, query.limit ?? 6));
    const country = query.country && query.country !== "ALL" ? query.country : "US";

    if (/^https?:\/\//i.test(query.query.trim())) {
      const targetUrl = query.query.trim();
      const imageUrls = await extractImagesFromPageUrl(targetUrl, 8);
      if (imageUrls.length === 0) {
        return {
          candidates: [],
          providerNotes: "No creative images extracted from Google Ads URL.",
          requiresConfig: !this.isConfigured(settings),
        };
      }
      const format = imageUrls.length > 1 ? "carousel" : "static";
      return {
        candidates: [
          {
            externalId: `google_url_${Date.now()}`,
            title: `Google Ad (${new URL(targetUrl).hostname})`,
            sourceType: "google_transparency",
            sourceUrl: targetUrl,
            format,
            country,
            nicheTags: ["google-transparency-url", format],
            imageUrls: format === "carousel" ? imageUrls : [imageUrls[0]],
          },
        ],
        providerNotes: `Extracted ${imageUrls.length} creative image(s) from URL.`,
      };
    }

    if (settings.searchApiKey.trim()) {
      const params = new URLSearchParams({
        engine: "google_ads_transparency_center",
        text: query.query,
        region: country,
        creative_format: "image",
        api_key: settings.searchApiKey.trim(),
      });
      const res = await fetch(
        `https://www.searchapi.io/api/v1/search?${params.toString()}`
      );
      const data = (await res.json()) as SearchApiGoogleAdsResponse;
      if (!res.ok || data.error) {
        throw new Error(data.error || `SearchApi Google Ads error (${res.status})`);
      }

      const candidates: DiscoveredAdCandidate[] = [];
      for (const ad of (data.ads ?? []).slice(0, limit)) {
        if (!ad.image_url) continue;
        if (query.format === "carousel") continue;
        candidates.push({
          externalId: ad.id || `gads_${candidates.length}`,
          title: ad.advertiser
            ? `${ad.advertiser} — Google Display Ad`
            : `Google Ad — ${query.query}`,
          sourceType: "google_transparency",
          sourceUrl: ad.details_link,
          format: "static",
          advertiserName: ad.advertiser,
          country,
          adStartDate: ad.first_shown,
          daysActive: safeDaysActive(ad.first_shown),
          nicheTags: [query.query.toLowerCase(), "google-transparency", "static"],
          imageUrls: [ad.image_url],
        });
      }

      return {
        candidates,
        providerNotes: `Fetched ${candidates.length} Google Transparency ad(s) via SearchApi.`,
      };
    }

    return {
      candidates: [],
      requiresConfig: true,
      providerNotes:
        "Google Ads Transparency keyword crawl requires a SearchApi Key in Settings (or paste a direct creative/page image URL).",
    };
  }
}
