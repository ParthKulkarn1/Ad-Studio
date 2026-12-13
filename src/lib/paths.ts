import fs from "node:fs";
import path from "node:path";

export function getDataRoot(): string {
  const root = process.env.AD_STUDIO_DATA_DIR
    ? path.resolve(process.env.AD_STUDIO_DATA_DIR)
    : path.join(process.cwd(), "data");
  fs.mkdirSync(root, { recursive: true });
  return root;
}

export function getBrandsDir(): string {
  const dir = path.join(getDataRoot(), "brands");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function getBrandDir(brandId: string): string {
  const safeId = sanitizeId(brandId);
  const dir = path.join(getBrandsDir(), safeId);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function getReferencesDir(): string {
  const dir = path.join(getDataRoot(), "references");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function getReferenceDir(refId: string): string {
  const safeId = sanitizeId(refId);
  const dir = path.join(getReferencesDir(), safeId);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function getDraftsDir(): string {
  const dir = path.join(getDataRoot(), "drafts");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function getDraftDir(draftId: string): string {
  const safeId = sanitizeId(draftId);
  const dir = path.join(getDraftsDir(), safeId);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function sanitizeId(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]/g, "_");
}

export function resolveSafeSubpath(baseDir: string, relativePath: string): string {
  const resolvedBase = path.resolve(baseDir);
  const target = path.resolve(resolvedBase, relativePath);
  if (!target.startsWith(resolvedBase + path.sep) && target !== resolvedBase) {
    throw new Error("Invalid path traversal attempt");
  }
  return target;
}
