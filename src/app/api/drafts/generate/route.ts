import { NextResponse } from "next/server";
import { z } from "zod";
import { runDraftGeneration } from "@/lib/pipeline/draft-runner";

const GenerateSchema = z.object({
  brandId: z.string().min(1),
  refId: z.string().min(1),
  executionMode: z.enum(["api", "local"]).optional(),
  exportChoice: z.enum(["both", "psd", "svg"]).optional(),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = GenerateSchema.parse(body);
    const draft = await runDraftGeneration(parsed);
    return NextResponse.json({ draft }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Generation failed" },
      { status: 400 }
    );
  }
}
