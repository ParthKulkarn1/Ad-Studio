import fs from "node:fs";
import { NextResponse } from "next/server";
import { getReferenceDir } from "@/lib/paths";
import { deleteReference } from "@/lib/store";

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ refId: string }> }
) {
  const { refId } = await context.params;
  const dir = getReferenceDir(refId);
  deleteReference(refId);
  if (fs.existsSync(dir)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  return NextResponse.json({ ok: true });
}
