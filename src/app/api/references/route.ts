import path from "node:path";
import { NextResponse } from "next/server";
import {
  ingestReferenceAd,
  type IngestSlideInput,
} from "@/lib/connectors/ingest";
import {
  extFromMime,
  extractImagesFromPageUrl,
  fetchImageBytes,
} from "@/lib/connectors/url-extractor";
import { listReferences } from "@/lib/store";
import type { AdSourceType } from "@/lib/types";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const format = url.searchParams.get("format");
  const source = url.searchParams.get("source");
  const minScore = Number(url.searchParams.get("minScore") || "0");
  const q = (url.searchParams.get("q") || "").trim().toLowerCase();

  let references = listReferences();

  if (format && format !== "all") {
    references = references.filter((r) => r.format === format);
  }
  if (source && source !== "all") {
    references = references.filter((r) => r.sourceType === source);
  }
  if (minScore > 0) {
    references = references.filter(
      (r) => (r.qualityScore ?? r.reproducibilityScore ?? 0) >= minScore
    );
  }
  if (q) {
    references = references.filter(
      (r) =>
        r.title.toLowerCase().includes(q) ||
        (r.advertiserName || "").toLowerCase().includes(q) ||
        r.nicheTags.some((t) => t.toLowerCase().includes(q))
    );
  }

  return NextResponse.json({ references });
}

export async function POST(req: Request) {
  try {
    const contentType = req.headers.get("content-type") || "";

    let title = "";
    let sourceType: AdSourceType = "upload";
    let sourceUrl: string | undefined;
    let nicheTags: string[] = [];
    let daysActive: number | undefined;
    let advertiserName: string | undefined;
    let allowDuplicate = false;
    const slides: IngestSlideInput[] = [];

    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      const files = [
        ...form.getAll("files"),
        ...(form.get("file") ? [form.get("file")] : []),
      ].filter((f): f is File => f instanceof File && f.size > 0);

      const rawUrl = String(form.get("sourceUrl") || "").trim();
      title = String(form.get("title") || "").trim();
      sourceType = String(form.get("sourceType") || "upload") as AdSourceType;
      advertiserName =
        String(form.get("advertiserName") || "").trim() || undefined;
      allowDuplicate = String(form.get("allowDuplicate") || "") === "true";
      nicheTags = String(form.get("nicheTags") || "")
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);
      const rawDays = form.get("daysActive");
      if (rawDays) daysActive = Number(rawDays) || undefined;

      if (files.length > 0) {
        for (const file of files) {
          const ext = path.extname(file.name).toLowerCase() || ".png";
          slides.push({
            bytes: Buffer.from(await file.arrayBuffer()),
            mimeType: file.type || "image/png",
            ext,
          });
        }
        if (!title) {
          const firstExt = path.extname(files[0].name);
          title =
            files.length > 1
              ? `${path.basename(files[0].name, firstExt)} (${files.length}-slide carousel)`
              : path.basename(files[0].name, firstExt);
        }
      } else if (rawUrl) {
        sourceUrl = rawUrl;
        sourceType = sourceType === "upload" ? "url" : sourceType;
        const imgUrls = await extractImagesFromPageUrl(rawUrl, 8);
        if (imgUrls.length === 0) {
          return NextResponse.json(
            { error: "No images found at sourceUrl" },
            { status: 400 }
          );
        }
        for (const u of imgUrls) {
          const fetched = await fetchImageBytes(u);
          slides.push({
            bytes: fetched.bytes,
            mimeType: fetched.mimeType,
            ext: extFromMime(fetched.mimeType),
          });
        }
      } else {
        return NextResponse.json(
          { error: "Provide one or more image files or a sourceUrl" },
          { status: 400 }
        );
      }
    } else {
      const body = (await req.json()) as {
        sourceUrl?: string;
        sourceUrls?: string[];
        title?: string;
        nicheTags?: string[];
        sourceType?: AdSourceType;
        advertiserName?: string;
        daysActive?: number;
        allowDuplicate?: boolean;
      };

      const rawUrls = body.sourceUrls?.length
        ? body.sourceUrls.map((u) => u.trim()).filter(Boolean)
        : body.sourceUrl
        ? [body.sourceUrl.trim()]
        : [];

      if (rawUrls.length === 0) {
        return NextResponse.json(
          { error: "sourceUrl or sourceUrls is required" },
          { status: 400 }
        );
      }

      sourceUrl = rawUrls[0];
      sourceType = body.sourceType || "url";
      title = body.title || "";
      nicheTags = body.nicheTags || [];
      advertiserName = body.advertiserName;
      daysActive = body.daysActive;
      allowDuplicate = Boolean(body.allowDuplicate);

      const resolvedImageUrls: string[] = [];
      if (rawUrls.length === 1) {
        const extracted = await extractImagesFromPageUrl(rawUrls[0], 8);
        resolvedImageUrls.push(...extracted);
      } else {
        resolvedImageUrls.push(...rawUrls.slice(0, 10));
      }

      if (resolvedImageUrls.length === 0) {
        return NextResponse.json(
          { error: "No creative images found at provided URL(s)" },
          { status: 400 }
        );
      }

      for (const u of resolvedImageUrls) {
        const fetched = await fetchImageBytes(u);
        slides.push({
          bytes: fetched.bytes,
          mimeType: fetched.mimeType,
          ext: extFromMime(fetched.mimeType),
        });
      }
    }

    const result = await ingestReferenceAd({
      title:
        title ||
        (slides.length > 1
          ? `Carousel Reference (${slides.length} slides)`
          : "Reference Ad"),
      sourceType,
      sourceUrl,
      nicheTags,
      advertiserName,
      daysActive,
      slides,
      allowDuplicate,
    });

    if (result.status === "duplicate") {
      return NextResponse.json(
        {
          duplicate: true,
          similarity: result.similarity,
          duplicateOf: result.duplicateOf,
          error: `Duplicate creative detected (${Math.round(
            result.similarity * 100
          )}% perceptual match with "${result.duplicateOf.title}").`,
        },
        { status: 409 }
      );
    }

    return NextResponse.json({ reference: result.reference }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Reference ingest failed" },
      { status: 500 }
    );
  }
}
