import type { AppSettings } from "../types";
import type {
  AdSourceConnector,
  ConnectorCrawlResult,
  CrawlQuery,
  DiscoveredAdCandidate,
} from "./base";
import { extractImagesFromPageUrl, safeDaysActive } from "./url-extractor";

interface SearchApiMetaResponse {
  ads?: Array<{
    ad_archive_id?: string;
    page_name?: string;
    start_date?: number | string;
    url?: string;
    snapshot?: {
      title?: string;
      body?: { text?: string };
      images?: Array<{ original_image_url?: string; resized_image_url?: string }>;
      cards?: Array<{
        title?: string;
        original_image_url?: string;
        resized_image_url?: string;
      }>;
    };
  }>;
  error?: string;
}

interface GraphArchiveResponse {
  data?: Array<{
    id: string;
    page_name?: string;
    ad_delivery_start_time?: string;
    ad_snapshot_url?: string;
    ad_creative_link_titles?: string[];
    ad_creative_bodies?: string[];
  }>;
  error?: { message?: string };
}

export class MetaAdLibraryConnector implements AdSourceConnector {
  readonly sourceType = "meta_library" as const;
  readonly displayName = "Meta Ad Library";

  isConfigured(settings: AppSettings): boolean {
    return Boolean(
      settings.metaAdLibraryToken.trim() || settings.searchApiKey.trim()
    );
  }

  async crawl(
    query: CrawlQuery,
    settings: AppSettings
  ): Promise<ConnectorCrawlResult> {
    const limit = Math.max(1, Math.min(12, query.limit ?? 6));
    const country = query.country && query.country !== "ALL" ? query.country : "US";

    // 1. Direct Meta Ad Library / snapshot URL pasted by user
    if (/^https?:\/\//i.test(query.query.trim())) {
      const targetUrl = query.query.trim();
      const imageUrls = await extractImagesFromPageUrl(targetUrl, 8);
      if (imageUrls.length === 0) {
        return {
          candidates: [],
          providerNotes:
            "No extractable creative images found at that Meta URL (Meta snapshot pages often require JS rendering or a Meta/SearchApi token).",
          requiresConfig: !this.isConfigured(settings),
        };
      }
      const format = imageUrls.length > 1 ? "carousel" : "static";
      return {
        candidates: [
          {
            externalId: `meta_url_${Date.now()}`,
            title: `Meta Ad (${new URL(targetUrl).hostname})`,
            sourceType: "meta_library",
            sourceUrl: targetUrl,
            format,
            country,
            nicheTags: ["meta-url", format],
            imageUrls: format === "carousel" ? imageUrls : [imageUrls[0]],
          },
        ],
        providerNotes: `Extracted ${imageUrls.length} creative image(s) from URL.`,
      };
    }

    // 2. SearchApi Meta Ad Library (structured JSON with carousel cards + start_date)
    if (settings.searchApiKey.trim()) {
      const params = new URLSearchParams({
        engine: "meta_ad_library",
        q: query.query,
        country,
        active_status: query.activeOnly === false ? "all" : "active",
        api_key: settings.searchApiKey.trim(),
      });
      if (query.format === "static") params.set("media_type", "image");
      if (query.format === "carousel") params.set("media_type", "image");

      const res = await fetch(
        `https://www.searchapi.io/api/v1/search?${params.toString()}`
      );
      const data = (await res.json()) as SearchApiMetaResponse;
      if (!res.ok || data.error) {
        throw new Error(data.error || `SearchApi Meta error (${res.status})`);
      }

      const candidates: DiscoveredAdCandidate[] = [];
      for (const ad of (data.ads ?? []).slice(0, limit)) {
        const cardImgs =
          ad.snapshot?.cards
            ?.map((c) => c.original_image_url || c.resized_image_url)
            .filter((u): u is string => Boolean(u)) ?? [];
        const singleImgs =
          ad.snapshot?.images
            ?.map((i) => i.original_image_url || i.resized_image_url)
            .filter((u): u is string => Boolean(u)) ?? [];
        const imageUrls = cardImgs.length > 1 ? cardImgs : singleImgs;
        if (imageUrls.length === 0) continue;

        const format: "static" | "carousel" =
          imageUrls.length > 1 ? "carousel" : "static";
        if (query.format !== "all" && query.format !== format) continue;

        const startIso =
          typeof ad.start_date === "number"
            ? new Date(ad.start_date * 1000).toISOString()
            : typeof ad.start_date === "string"
            ? ad.start_date
            : undefined;

        candidates.push({
          externalId: ad.ad_archive_id || `meta_${candidates.length}`,
          title:
            ad.snapshot?.title ||
            ad.page_name ||
            `Meta Ad — ${query.query}`,
          sourceType: "meta_library",
          sourceUrl: ad.url,
          format,
          advertiserName: ad.page_name,
          country,
          adStartDate: startIso,
          daysActive: safeDaysActive(startIso),
          nicheTags: [query.query.toLowerCase(), "meta-ad-library", format],
          imageUrls: imageUrls.slice(0, 8),
        });
      }

      return {
        candidates,
        providerNotes: `Fetched ${candidates.length} ad(s) via SearchApi Meta Ad Library.`,
      };
    }

    // 3. Official Meta Graph API /ads_archive
    if (settings.metaAdLibraryToken.trim()) {
      const params = new URLSearchParams({
        access_token: settings.metaAdLibraryToken.trim(),
        ad_reached_countries: JSON.stringify([country]),
        search_terms: query.query,
        ad_active_status: query.activeOnly === false ? "ALL" : "ACTIVE",
        ad_type: "ALL",
        media_type: "IMAGE",
        fields:
          "id,page_name,ad_delivery_start_time,ad_snapshot_url,ad_creative_link_titles,ad_creative_bodies",
        limit: String(limit),
      });
      const res = await fetch(
        `https://graph.facebook.com/v21.0/ads_archive?${params.toString()}`
      );
      const payload = (await res.json()) as GraphArchiveResponse;
      if (!res.ok || payload.error) {
        throw new Error(
          payload.error?.message || `Meta Graph API error (${res.status})`
        );
      }

      const candidates: DiscoveredAdCandidate[] = [];
      for (const item of payload.data ?? []) {
        if (!item.ad_snapshot_url) continue;
        let imageUrls: string[] = [];
        try {
          imageUrls = await extractImagesFromPageUrl(item.ad_snapshot_url, 8);
        } catch {
          continue;
        }
        if (imageUrls.length === 0) continue;
        const format: "static" | "carousel" =
          imageUrls.length > 1 ? "carousel" : "static";
        if (query.format !== "all" && query.format !== format) continue;

        candidates.push({
          externalId: item.id,
          title:
            item.ad_creative_link_titles?.[0] ||
            item.page_name ||
            `Meta Ad ${item.id}`,
          sourceType: "meta_library",
          sourceUrl: item.ad_snapshot_url,
          format,
          advertiserName: item.page_name,
          country,
          adStartDate: item.ad_delivery_start_time,
          daysActive: safeDaysActive(item.ad_delivery_start_time),
          nicheTags: [query.query.toLowerCase(), "meta-ad-library", format],
          imageUrls,
        });
      }

      return {
        candidates,
        providerNotes: `Queried Meta Graph API (/ads_archive) and resolved ${candidates.length} creative(s).`,
      };
    }

    return {
      candidates: [],
      requiresConfig: true,
      providerNotes:
        "Meta Ad Library keyword crawl requires a Meta Ad Library Access Token or SearchApi Key in Settings (or paste a direct ad/page image URL).",
    };
  }
}
