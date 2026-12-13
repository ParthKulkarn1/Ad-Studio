import { NextResponse } from "next/server";
import { z } from "zod";
import { getSettings, saveSettings } from "@/lib/store";

const SettingsPatchSchema = z.object({
  executionMode: z.enum(["api", "local"]).optional(),
  apiProvider: z.enum(["gemini", "openai_compatible"]).optional(),
  geminiApiKey: z.string().optional(),
  geminiVisionModel: z.string().optional(),
  geminiImageModel: z.string().optional(),
  openaiCompatibleBaseUrl: z.string().optional(),
  openaiCompatibleApiKey: z.string().optional(),
  openaiCompatibleModel: z.string().optional(),
  localOllamaUrl: z.string().optional(),
  localVisionModel: z.string().optional(),
  localTextModel: z.string().optional(),
  localComfyUrl: z.string().optional(),
  defaultStaticExport: z.enum(["both", "psd", "svg"]).optional(),
  defaultVideoExport: z.enum(["both", "fcpxml", "otio"]).optional(),
  metaAdLibraryToken: z.string().optional(),
  searchApiKey: z.string().optional(),
});

function maskSecret(val: string): string {
  return val ? "••••••••" + val.slice(-4) : "";
}

function formatSettingsResponse(s: ReturnType<typeof getSettings>) {
  return {
    ...s,
    hasGeminiKey: Boolean(s.geminiApiKey.trim()),
    hasMetaToken: Boolean(s.metaAdLibraryToken.trim()),
    hasSearchApiKey: Boolean(s.searchApiKey.trim()),
    geminiApiKey: maskSecret(s.geminiApiKey),
    openaiCompatibleApiKey: maskSecret(s.openaiCompatibleApiKey),
    metaAdLibraryToken: maskSecret(s.metaAdLibraryToken),
    searchApiKey: maskSecret(s.searchApiKey),
  };
}

export async function GET() {
  return NextResponse.json(formatSettingsResponse(getSettings()));
}

export async function PUT(req: Request) {
  try {
    const body = await req.json();
    const parsed = SettingsPatchSchema.parse(body);

    const patch: Record<string, unknown> = { ...parsed };
    for (const secretField of [
      "geminiApiKey",
      "openaiCompatibleApiKey",
      "metaAdLibraryToken",
      "searchApiKey",
    ] as const) {
      const val = parsed[secretField];
      if (typeof val === "string" && val.startsWith("••••")) {
        delete patch[secretField];
      }
    }

    const updated = saveSettings(patch);
    return NextResponse.json(formatSettingsResponse(updated));
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Invalid settings" },
      { status: 400 }
    );
  }
}
