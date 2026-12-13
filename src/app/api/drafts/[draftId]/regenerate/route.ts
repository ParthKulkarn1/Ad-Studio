import { NextResponse } from "next/server";
import { z } from "zod";
import { regenerateDraftPart } from "@/lib/pipeline/draft-runner";

const RegenSchema = z.object({
  action: z.enum(["swap_product", "update_copy", "regenerate_bg", "switch_export"]),
  sceneIndex: z.number().int().min(0).optional(),
  assetId: z.string().optional(),
  layerUpdates: z.record(z.string()).optional(),
  exportChoice: z.enum(["both", "psd", "svg"]).optional(),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ draftId: string }> }
) {
  try {
    const { draftId } = await context.params;
    const body = await req.json();
    const parsed = RegenSchema.parse(body);
    const draft = await regenerateDraftPart({ draftId, ...parsed });
    return NextResponse.json({ draft });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Update failed" },
      { status: 400 }
    );
  }
}
