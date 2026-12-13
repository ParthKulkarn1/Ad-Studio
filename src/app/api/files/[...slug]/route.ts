import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { getDataRoot, resolveSafeSubpath } from "@/lib/paths";

const MIME_MAP: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".psd": "application/octet-stream",
  ".zip": "application/zip",
  ".json": "application/json",
  ".md": "text/markdown; charset=utf-8",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".woff2": "font/woff2",
};

export async function GET(
  _req: Request,
  context: { params: Promise<{ slug: string[] }> }
) {
  try {
    const { slug } = await context.params;
    const rel = slug.join("/");
    const root = getDataRoot();
    const target = resolveSafeSubpath(root, rel);

    if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
      return NextResponse.json({ error: "File not found" }, { status: 404 });
    }

    const ext = path.extname(target).toLowerCase();
    const contentType = MIME_MAP[ext] || "application/octet-stream";
    const data = fs.readFileSync(target);
    return new NextResponse(data, {
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return NextResponse.json({ error: "Invalid file path" }, { status: 400 });
  }
}
