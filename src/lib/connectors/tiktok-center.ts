import type { AppSettings } from "../types";
import type {
  AdSourceConnector,
  ConnectorCrawlResult,
  CrawlQuery,
  DiscoveredAdCandidate,
} from "./base";
import { extractImagesFromPageUrl, safeDaysActive } from "./url-extractor";

interface SearchApiTikTokResponse {
  ads?: Array<{
    id?: string;
    ad_title?: string;
    brand_name?: string;
    first_shown_datetime?: string;
    cover_image?: string;
    image_url?: string;
    images?: string[];
    link?: string;
  }>;
  error?: string;
}

export class TikTokCreativeConnector implements AdSourceConnector {
  readonly sourceType = "tiktok_center" as const;
  readonly displayName = "TikTok Creative Center";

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
          providerNotes: "No creative images extracted from TikTok URL.",
          requiresConfig: !this.isConfigured(settings),
        };
      }
      const format = imageUrls.length > 1 ? "carousel" : "static";
      return {
        candidates: [
          {
            externalId: `tiktok_url_${Date.now()}`,
            title: `TikTok Creative (${new URL(targetUrl).hostname})`,
            sourceType: "tiktok_center",
            sourceUrl: targetUrl,
            format,
            country,
            nicheTags: ["tiktok-url", format],
            imageUrls: format === "carousel" ? imageUrls : [imageUrls[0]],
          },
        ],
        providerNotes: `Extracted ${imageUrls.length} creative image(s) from URL.`,
      };
    }

    if (settings.searchApiKey.trim()) {
      const params = new URLSearchParams({
        engine: "tiktok_ads_library",
        q: query.query,
        country,
        api_key: settings.searchApiKey.trim(),
      });
      const res = await fetch(
        `https://www.searchapi.io/api/v1/search?${params.toString()}`
      );
      const data = (await res.json()) as SearchApiTikTokResponse;
      if (!res.ok || data.error) {
        throw new Error(data.error || `SearchApi TikTok error (${res.status})`);
      }

      const candidates: DiscoveredAdCandidate[] = [];
      for (const ad of (data.ads ?? []).slice(0, limit)) {
        const imgs = ad.images?.length
          ? ad.images
          : [ad.image_url || ad.cover_image].filter((u): u is string => Boolean(u));
        if (imgs.length === 0) continue;

        const format: "static" | "carousel" =
          imgs.length > 1 ? "carousel" : "static";
        if (query.format !== "all" && query.format !== format) continue;

        candidates.push({
          externalId: ad.id || `tt_${candidates.length}`,
          title: ad.ad_title || ad.brand_name || `TikTok Ad — ${query.query}`,
          sourceType: "tiktok_center",
          sourceUrl: ad.link,
          format,
          advertiserName: ad.brand_name,
          country,
          adStartDate: ad.first_shown_datetime,
          daysActive: safeDaysActive(ad.first_shown_datetime),
          nicheTags: [query.query.toLowerCase(), "tiktok-creative-center", format],
          imageUrls: imgs.slice(0, 8),
        });
      }

      return {
        candidates,
        providerNotes: `Fetched ${candidates.length} TikTok ad(s) via SearchApi.`,
      };
    }

    return {
      candidates: [],
      requiresConfig: true,
      providerNotes:
        "TikTok Creative Center keyword crawl requires a SearchApi Key in Settings (or paste a direct TikTok/creative image URL).",
    };
  }
}
