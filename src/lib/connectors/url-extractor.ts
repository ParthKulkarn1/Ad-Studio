import { computeDaysActive } from "../scoring";

export interface FetchedImageBytes {
  bytes: Buffer;
  mimeType: string;
  sourceUrl: string;
}

export function extFromMime(mimeType: string): string {
  const lower = mimeType.toLowerCase();
  if (lower.includes("jpeg") || lower.includes("jpg")) return ".jpg";
  if (lower.includes("webp")) return ".webp";
  if (lower.includes("svg")) return ".svg";
  return ".png";
}

export async function fetchImageBytes(url: string): Promise<FetchedImageBytes> {
  const res = await fetch(url, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
      Accept: "image/avif,image/webp,image/png,image/jpeg,*/*;q=0.8",
    },
  });
  if (!res.ok) {
    throw new Error(`Image fetch failed (${res.status}) for ${url}`);
  }
  const contentType = (res.headers.get("content-type") || "").toLowerCase();
  if (!contentType.startsWith("image/") && !contentType.includes("octet-stream")) {
    throw new Error(`URL did not return an image (content-type: ${contentType})`);
  }
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length < 128) {
    throw new Error(`Fetched image is empty or too small (${bytes.length} bytes)`);
  }
  return {
    bytes,
    mimeType: contentType.startsWith("image/") ? contentType.split(";")[0] : "image/png",
    sourceUrl: url,
  };
}

/**
 * Extracts creative image URLs from an HTML page (OpenGraph, Twitter Card, or img tags)
 * when a user pastes an ad snapshot or landing page URL instead of a direct .png/.jpg URL.
 */
export async function extractImagesFromPageUrl(
  pageUrl: string,
  maxImages = 6
): Promise<string[]> {
  const res = await fetch(pageUrl, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
      Accept: "text/html,application/xhtml+xml,image/*;q=0.9",
    },
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch URL (${res.status})`);
  }
  const contentType = (res.headers.get("content-type") || "").toLowerCase();
  if (contentType.startsWith("image/")) {
    return [pageUrl];
  }

  const html = await res.text();
  const found = new Set<string>();

  const metaRegex =
    /<meta[^>]+(?:property|name)=["'](?:og:image|og:image:url|twitter:image)["'][^>]+content=["']([^"']+)["'][^>]*>/gi;
  for (const match of html.matchAll(metaRegex)) {
    try {
      const abs = new URL(match[1].replace(/&amp;/g, "&"), pageUrl).toString();
      found.add(abs);
    } catch {
      // Ignore malformed URLs
    }
  }

  const imgRegex = /<img[^>]+src=["']([^"']+)["'][^>]*>/gi;
  for (const match of html.matchAll(imgRegex)) {
    if (found.size >= maxImages) break;
    const rawSrc = match[1].replace(/&amp;/g, "&");
    if (rawSrc.startsWith("data:") || /pixel|spacer|1x1|favicon/i.test(rawSrc)) {
      continue;
    }
    try {
      const abs = new URL(rawSrc, pageUrl).toString();
      found.add(abs);
    } catch {
      // Ignore malformed URLs
    }
  }

  return Array.from(found).slice(0, maxImages);
}

export function safeDaysActive(startDate?: string): number | undefined {
  return computeDaysActive(startDate);
}
