import fs from "node:fs";
import { NextResponse } from "next/server";
import { getDraftDir } from "@/lib/paths";
import { deleteDraft, getDraft } from "@/lib/store";

export async function GET(
  _req: Request,
  context: { params: Promise<{ draftId: string }> }
) {
  const { draftId } = await context.params;
  const draft = getDraft(draftId);
  if (!draft) {
    return NextResponse.json({ error: "Draft not found" }, { status: 404 });
  }
  return NextResponse.json({ draft });
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ draftId: string }> }
) {
  const { draftId } = await context.params;
  const dir = getDraftDir(draftId);
  deleteDraft(draftId);
  if (fs.existsSync(dir)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  return NextResponse.json({ ok: true });
}
