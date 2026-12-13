import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { zipDirectory } from "@/lib/exporter/static-exporter";
import { getDraftDir, resolveSafeSubpath } from "@/lib/paths";
import { getDraft } from "@/lib/store";

export async function GET(
  req: Request,
  context: { params: Promise<{ draftId: string }> }
) {
  const { draftId } = await context.params;
  const draft = getDraft(draftId);
  if (!draft) {
    return NextResponse.json({ error: "Draft not found" }, { status: 404 });
  }

  const url = new URL(req.url);
  const format = url.searchParams.get("format"); // both | psd | svg
  const raw = url.searchParams.get("raw"); // psd | svg
  const slideParam = url.searchParams.get("slide");
  const slideIdx = slideParam !== null ? Math.max(0, Number(slideParam) || 0) : 0;
  const draftDir = getDraftDir(draftId);

  const slideArtifact = draft.artifacts.slideArtifacts?.[slideIdx];
  const slideTag =
    (draft.artifacts.slideArtifacts?.length ?? 0) > 1
      ? `_slide_${String(slideIdx + 1).padStart(2, "0")}`
      : "";

  if (raw === "psd") {
    const rel = slideArtifact?.editablePsd || draft.artifacts.editablePsd;
    if (rel) {
      const filePath = resolveSafeSubpath(draftDir, rel);
      const bytes = fs.readFileSync(filePath);
      return new NextResponse(bytes, {
        headers: {
          "Content-Type": "application/octet-stream",
          "Content-Disposition": `attachment; filename="${draftId}${slideTag}_editable.psd"`,
        },
      });
    }
  }

  if (raw === "svg") {
    const rel = slideArtifact?.editableSvg || draft.artifacts.editableSvg;
    if (rel) {
      const filePath = resolveSafeSubpath(draftDir, rel);
      const bytes = fs.readFileSync(filePath);
      return new NextResponse(bytes, {
        headers: {
          "Content-Type": "image/svg+xml",
          "Content-Disposition": `attachment; filename="${draftId}${slideTag}_editable.svg"`,
        },
      });
    }
  }

  const bundleDir = draft.artifacts.bundleDir
    ? resolveSafeSubpath(draftDir, draft.artifacts.bundleDir)
    : path.join(draftDir, "bundle");
  if (!fs.existsSync(bundleDir)) {
    return NextResponse.json({ error: "Export bundle missing" }, { status: 404 });
  }

  const customZipPath = path.join(
    draftDir,
    format ? `bundle_${format}.zip` : "bundle.zip"
  );

  if (format === "psd") {
    await zipDirectory(
      bundleDir,
      customZipPath,
      (rel) => !rel.endsWith("editable.svg")
    );
  } else if (format === "svg") {
    await zipDirectory(
      bundleDir,
      customZipPath,
      (rel) => !rel.endsWith("editable.psd")
    );
  } else if (!fs.existsSync(customZipPath)) {
    await zipDirectory(bundleDir, customZipPath);
  }

  const zipBytes = fs.readFileSync(customZipPath);
  return new NextResponse(zipBytes, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${draftId}_${
        format || draft.exportChoice
      }_bundle.zip"`,
    },
  });
}
