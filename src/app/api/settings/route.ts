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
});

export async function GET() {
  const s = getSettings();
  return NextResponse.json({
    ...s,
    hasGeminiKey: Boolean(s.geminiApiKey.trim()),
    geminiApiKey: s.geminiApiKey ? "••••••••" + s.geminiApiKey.slice(-4) : "",
    openaiCompatibleApiKey: s.openaiCompatibleApiKey
      ? "••••••••" + s.openaiCompatibleApiKey.slice(-4)
      : "",
  });
}

export async function PUT(req: Request) {
  try {
    const body = await req.json();
    const parsed = SettingsPatchSchema.parse(body);

    const patch: Record<string, unknown> = { ...parsed };
    if (
      typeof parsed.geminiApiKey === "string" &&
      parsed.geminiApiKey.startsWith("••••")
    ) {
      delete patch.geminiApiKey;
    }
    if (
      typeof parsed.openaiCompatibleApiKey === "string" &&
      parsed.openaiCompatibleApiKey.startsWith("••••")
    ) {
      delete patch.openaiCompatibleApiKey;
    }

    const updated = saveSettings(patch);
    return NextResponse.json({
      ...updated,
      hasGeminiKey: Boolean(updated.geminiApiKey.trim()),
      geminiApiKey: updated.geminiApiKey
        ? "••••••••" + updated.geminiApiKey.slice(-4)
        : "",
      openaiCompatibleApiKey: updated.openaiCompatibleApiKey
        ? "••••••••" + updated.openaiCompatibleApiKey.slice(-4)
        : "",
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Invalid settings" },
      { status: 400 }
    );
  }
}
