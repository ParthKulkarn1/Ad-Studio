import { DatabaseSync } from "node:sqlite";
import path from "node:path";
import { getDataRoot } from "./paths";
import type {
  AppSettings,
  BrandProfile,
  DraftRecord,
  ReferenceAd,
} from "./types";

let dbInstance: DatabaseSync | null = null;

function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;
  const dbPath = path.join(getDataRoot(), "studio.db");
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS brands (
      brand_id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      data_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS reference_ads (
      ref_id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      source_type TEXT NOT NULL,
      format TEXT NOT NULL,
      data_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS drafts (
      draft_id TEXT PRIMARY KEY,
      brand_id TEXT NOT NULL,
      ref_id TEXT NOT NULL,
      status TEXT NOT NULL,
      data_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
  dbInstance = db;
  return db;
}

export function closeDb(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

export function defaultSettings(): AppSettings {
  return {
    executionMode: process.env.AD_STUDIO_MODE === "local" ? "local" : "api",
    apiProvider: "gemini",
    geminiApiKey: process.env.GEMINI_API_KEY ?? "",
    geminiVisionModel: process.env.GEMINI_VISION_MODEL ?? "gemini-2.5-flash",
    geminiImageModel: process.env.GEMINI_IMAGE_MODEL ?? "imagen-3.0-generate-002",
    openaiCompatibleBaseUrl:
      process.env.OPENAI_BASE_URL ?? "https://api.openai.com/v1",
    openaiCompatibleApiKey: process.env.OPENAI_API_KEY ?? "",
    openaiCompatibleModel: process.env.OPENAI_MODEL ?? "gpt-4o",
    localOllamaUrl: process.env.OLLAMA_BASE_URL ?? "http://127.0.0.1:11434",
    localVisionModel: process.env.OLLAMA_VISION_MODEL ?? "llama3.2-vision",
    localTextModel: process.env.OLLAMA_TEXT_MODEL ?? "llama3.1",
    localComfyUrl: process.env.COMFYUI_BASE_URL ?? "http://127.0.0.1:8188",
    defaultStaticExport: "both",
    defaultVideoExport: "both",
    metaAdLibraryToken: process.env.META_AD_LIBRARY_TOKEN ?? "",
    searchApiKey: process.env.SEARCHAPI_KEY ?? "",
  };
}

export function getSettings(): AppSettings {
  const db = getDb();
  const row = db
    .prepare("SELECT value_json FROM settings WHERE key = ?")
    .get("app_settings") as { value_json: string } | undefined;
  const base = defaultSettings();
  if (!row) return base;
  try {
    return { ...base, ...JSON.parse(row.value_json) };
  } catch {
    return base;
  }
}

export function saveSettings(partial: Partial<AppSettings>): AppSettings {
  const db = getDb();
  const merged = { ...getSettings(), ...partial };
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO settings (key, value_json, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
  ).run("app_settings", JSON.stringify(merged), now);
  return merged;
}

export function listBrands(): BrandProfile[] {
  const db = getDb();
  const rows = db
    .prepare("SELECT data_json FROM brands ORDER BY updated_at DESC")
    .all() as Array<{ data_json: string }>;
  return rows.map((r) => JSON.parse(r.data_json) as BrandProfile);
}

export function getBrand(brandId: string): BrandProfile | null {
  const db = getDb();
  const row = db
    .prepare("SELECT data_json FROM brands WHERE brand_id = ?")
    .get(brandId) as { data_json: string } | undefined;
  return row ? (JSON.parse(row.data_json) as BrandProfile) : null;
}

export function saveBrand(brand: BrandProfile): BrandProfile {
  const db = getDb();
  const updated: BrandProfile = {
    ...brand,
    updatedAt: new Date().toISOString(),
  };
  db.prepare(
    `INSERT INTO brands (brand_id, name, data_json, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(brand_id) DO UPDATE SET
       name = excluded.name,
       data_json = excluded.data_json,
       updated_at = excluded.updated_at`
  ).run(updated.brandId, updated.name, JSON.stringify(updated), updated.updatedAt);
  return updated;
}

export function deleteBrand(brandId: string): void {
  const db = getDb();
  db.prepare("DELETE FROM brands WHERE brand_id = ?").run(brandId);
}

export function listReferences(): ReferenceAd[] {
  const db = getDb();
  const rows = db
    .prepare("SELECT data_json FROM reference_ads ORDER BY created_at DESC")
    .all() as Array<{ data_json: string }>;
  return rows.map((r) => JSON.parse(r.data_json) as ReferenceAd);
}

export function getReference(refId: string): ReferenceAd | null {
  const db = getDb();
  const row = db
    .prepare("SELECT data_json FROM reference_ads WHERE ref_id = ?")
    .get(refId) as { data_json: string } | undefined;
  return row ? (JSON.parse(row.data_json) as ReferenceAd) : null;
}

export function saveReference(ref: ReferenceAd): ReferenceAd {
  const db = getDb();
  db.prepare(
    `INSERT INTO reference_ads (ref_id, title, source_type, format, data_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(ref_id) DO UPDATE SET
       title = excluded.title,
       source_type = excluded.source_type,
       format = excluded.format,
       data_json = excluded.data_json`
  ).run(
    ref.refId,
    ref.title,
    ref.sourceType,
    ref.format,
    JSON.stringify(ref),
    ref.createdAt
  );
  return ref;
}

export function deleteReference(refId: string): void {
  const db = getDb();
  db.prepare("DELETE FROM reference_ads WHERE ref_id = ?").run(refId);
}

export function listDrafts(): DraftRecord[] {
  const db = getDb();
  const rows = db
    .prepare("SELECT data_json FROM drafts ORDER BY updated_at DESC")
    .all() as Array<{ data_json: string }>;
  return rows.map((r) => JSON.parse(r.data_json) as DraftRecord);
}

export function getDraft(draftId: string): DraftRecord | null {
  const db = getDb();
  const row = db
    .prepare("SELECT data_json FROM drafts WHERE draft_id = ?")
    .get(draftId) as { data_json: string } | undefined;
  return row ? (JSON.parse(row.data_json) as DraftRecord) : null;
}

export function saveDraft(draft: DraftRecord): DraftRecord {
  const db = getDb();
  const updated: DraftRecord = {
    ...draft,
    updatedAt: new Date().toISOString(),
  };
  db.prepare(
    `INSERT INTO drafts (draft_id, brand_id, ref_id, status, data_json, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(draft_id) DO UPDATE SET
       status = excluded.status,
       data_json = excluded.data_json,
       updated_at = excluded.updated_at`
  ).run(
    updated.draftId,
    updated.brandId,
    updated.refId,
    updated.status,
    JSON.stringify(updated),
    updated.updatedAt
  );
  return updated;
}

export function deleteDraft(draftId: string): void {
  const db = getDb();
  db.prepare("DELETE FROM drafts WHERE draft_id = ?").run(draftId);
}
