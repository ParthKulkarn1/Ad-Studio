import { NextResponse } from "next/server";
import { z } from "zod";
import {
  listConnectorStatus,
  runCrawlAndIngest,
} from "@/lib/connectors/registry";
import { getSettings } from "@/lib/store";

const CrawlSchema = z.object({
  source: z.enum(["meta_library", "tiktok_center", "google_transparency"]),
  query: z.string().min(1),
  country: z.string().default("US"),
  format: z.enum(["all", "static", "carousel"]).default("all"),
  activeOnly: z.boolean().optional(),
  limit: z.number().int().min(1).max(12).optional(),
  executionMode: z.enum(["api", "local"]).optional(),
});

export async function GET() {
  const settings = getSettings();
  return NextResponse.json({ connectors: listConnectorStatus(settings) });
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = CrawlSchema.parse(body);
    const settings = getSettings();
    const summary = await runCrawlAndIngest({
      query: {
        source: parsed.source,
        query: parsed.query,
        country: parsed.country,
        format: parsed.format,
        activeOnly: parsed.activeOnly,
        limit: parsed.limit,
      },
      settings,
      executionMode: parsed.executionMode,
    });
    return NextResponse.json(summary);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Crawl failed" },
      { status: 400 }
    );
  }
}
