import { NextResponse } from "next/server";
import { z } from "zod";
import {
  runBatchDraftGeneration,
  runDraftGeneration,
} from "@/lib/pipeline/draft-runner";

const GenerateSchema = z
  .object({
    brandId: z.string().min(1),
    refId: z.string().min(1).optional(),
    refIds: z.array(z.string().min(1)).optional(),
    executionMode: z.enum(["api", "local"]).optional(),
    exportChoice: z.enum(["both", "psd", "svg"]).optional(),
  })
  .refine((v) => Boolean(v.refId || (v.refIds && v.refIds.length > 0)), {
    message: "Provide refId or refIds",
  });

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = GenerateSchema.parse(body);
    if (parsed.refIds && parsed.refIds.length > 0) {
      const drafts = await runBatchDraftGeneration({
        brandId: parsed.brandId,
        refIds: parsed.refIds,
        executionMode: parsed.executionMode,
        exportChoice: parsed.exportChoice,
      });
      return NextResponse.json(
        { draft: drafts[0], drafts },
        { status: 201 }
      );
    }

    const draft = await runDraftGeneration({
      brandId: parsed.brandId,
      refId: parsed.refId!,
      executionMode: parsed.executionMode,
      exportChoice: parsed.exportChoice,
    });
    return NextResponse.json({ draft, drafts: [draft] }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Generation failed" },
      { status: 400 }
    );
  }
}
