import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { inspectImage } from "@/lib/image-tools";
import { getReferenceDir, sanitizeId } from "@/lib/paths";
import { listReferences, saveReference } from "@/lib/store";
import type { AdSourceType, ReferenceAd } from "@/lib/types";

export async function GET() {
  return NextResponse.json({ references: listReferences() });
}

export async function POST(req: Request) {
  try {
    const contentType = req.headers.get("content-type") || "";
    const refId = `ref_${randomUUID().slice(0, 8)}`;
    const refDir = getReferenceDir(refId);
    const now = new Date().toISOString();

    let title = "Reference Ad";
    let sourceType: AdSourceType = "upload";
    let sourceUrl: string | undefined;
    let nicheTags: string[] = [];
    let daysActive: number | undefined;
    let fileBytes: Buffer;
    let ext = ".png";
    let mimeType = "image/png";

    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      const file = form.get("file");
      const rawUrl = String(form.get("sourceUrl") || "").trim();
      title = String(form.get("title") || "").trim() || title;
      sourceType = (String(form.get("sourceType") || "upload") as AdSourceType);
      nicheTags = String(form.get("nicheTags") || "")
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);
      const rawDays = form.get("daysActive");
      if (rawDays) daysActive = Number(rawDays) || undefined;

      if (file instanceof File && file.size > 0) {
        ext = path.extname(file.name).toLowerCase() || ".png";
        mimeType = file.type || "image/png";
        fileBytes = Buffer.from(await file.arrayBuffer());
        if (title === "Reference Ad") {
          title = path.basename(file.name, ext);
        }
      } else if (rawUrl) {
        sourceUrl = rawUrl;
        sourceType = "url";
        const fetched = await fetch(rawUrl);
        if (!fetched.ok) {
          return NextResponse.json(
            { error: `Failed to fetch URL (${fetched.status})` },
            { status: 400 }
          );
        }
        mimeType = fetched.headers.get("content-type") || "image/png";
        ext = mimeType.includes("jpeg")
          ? ".jpg"
          : mimeType.includes("webp")
          ? ".webp"
          : ".png";
        fileBytes = Buffer.from(await fetched.arrayBuffer());
      } else {
        return NextResponse.json(
          { error: "Provide an image file or sourceUrl" },
          { status: 400 }
        );
      }
    } else {
      const body = (await req.json()) as {
        sourceUrl?: string;
        title?: string;
        nicheTags?: string[];
        sourceType?: AdSourceType;
      };
      if (!body.sourceUrl) {
        return NextResponse.json(
          { error: "sourceUrl is required" },
          { status: 400 }
        );
      }
      sourceUrl = body.sourceUrl;
      sourceType = body.sourceType || "url";
      title = body.title || "Imported URL Ad";
      nicheTags = body.nicheTags || [];
      const fetched = await fetch(sourceUrl);
      if (!fetched.ok) {
        return NextResponse.json(
          { error: `Failed to fetch URL (${fetched.status})` },
          { status: 400 }
        );
      }
      mimeType = fetched.headers.get("content-type") || "image/png";
      ext = mimeType.includes("jpeg")
        ? ".jpg"
        : mimeType.includes("webp")
        ? ".webp"
        : ".png";
      fileBytes = Buffer.from(await fetched.arrayBuffer());
    }

    const filename = `${sanitizeId(refId)}${ext}`;
    const absPath = path.join(refDir, filename);
    fs.writeFileSync(absPath, fileBytes);

    const info = await inspectImage(absPath);
    const ref: ReferenceAd = {
      refId,
      title,
      sourceType,
      sourceUrl,
      format: "static",
      nicheTags,
      daysActive,
      reproducibilityScore: 8.5,
      relativePath: filename,
      mimeType,
      width: info.width,
      height: info.height,
      aspectRatio: info.aspectRatio,
      createdAt: now,
    };

    const saved = saveReference(ref);
    return NextResponse.json({ reference: saved }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Reference ingest failed" },
      { status: 500 }
    );
  }
}
