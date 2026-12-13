import { exec } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { getDraftDir, resolveSafeSubpath } from "@/lib/paths";
import { getDraft } from "@/lib/store";

export async function POST(
  _req: Request,
  context: { params: Promise<{ draftId: string }> }
) {
  const { draftId } = await context.params;
  const draft = getDraft(draftId);
  if (!draft) {
    return NextResponse.json({ error: "Draft not found" }, { status: 404 });
  }

  const draftDir = getDraftDir(draftId);
  const targetDir = draft.artifacts.bundleDir
    ? resolveSafeSubpath(draftDir, draft.artifacts.bundleDir)
    : draftDir;

  if (!fs.existsSync(targetDir)) {
    return NextResponse.json({ error: "Folder not found" }, { status: 404 });
  }

  if (process.platform === "win32") {
    exec(`explorer.exe "${path.resolve(targetDir)}"`);
  } else if (process.platform === "darwin") {
    exec(`open "${path.resolve(targetDir)}"`);
  } else {
    exec(`xdg-open "${path.resolve(targetDir)}"`);
  }

  return NextResponse.json({ ok: true, path: path.resolve(targetDir) });
}
