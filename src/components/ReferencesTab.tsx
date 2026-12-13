"use client";

import { useState } from "react";
import { Upload, Link as LinkIcon, Trash2, ArrowRight, Globe } from "lucide-react";
import type { AdSourceType, ReferenceAd } from "@/lib/types";

export function ReferencesTab({
  references,
  selectedRefId,
  onSelectRef,
  onReferencesChanged,
  onGoToStudio,
}: {
  references: ReferenceAd[];
  selectedRefId: string;
  onSelectRef: (id: string) => void;
  onReferencesChanged: () => void;
  onGoToStudio: () => void;
}) {
  const [title, setTitle] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [sourceType, setSourceType] = useState<AdSourceType>("upload");
  const [nicheTags, setNicheTags] = useState("skincare, hero-product");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("title", title || file.name);
      fd.append("sourceType", sourceType);
      fd.append("nicheTags", nicheTags);
      const res = await fetch("/api/references", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Upload failed");
      setTitle("");
      onSelectRef(data.reference.refId);
      onReferencesChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setBusy(false);
      e.target.value = "";
    }
  }

  async function handleUrlImport(e: React.FormEvent) {
    e.preventDefault();
    if (!sourceUrl.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/references", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceUrl,
          title: title || "URL Reference Ad",
          sourceType: "url",
          nicheTags: nicheTags
            .split(",")
            .map((t) => t.trim())
            .filter(Boolean),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Import failed");
      setSourceUrl("");
      setTitle("");
      onSelectRef(data.reference.refId);
      onReferencesChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Import failed");
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(refId: string) {
    await fetch(`/api/references/${refId}`, { method: "DELETE" });
    onReferencesChanged();
  }

  return (
    <div className="space-y-6">
      {/* Ingest Bar */}
      <div className="grid grid-cols-1 gap-4 rounded-2xl border border-zinc-800 bg-zinc-900/40 p-5 lg:grid-cols-2">
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Upload className="h-4 w-4 text-indigo-400" />
            Upload Reference Ad Image
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ad title (optional)"
              className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white"
            />
            <select
              value={sourceType}
              onChange={(e) => setSourceType(e.target.value as AdSourceType)}
              className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white"
            >
              <option value="upload">Manual Upload</option>
              <option value="meta_library">Meta Ad Library</option>
              <option value="tiktok_center">TikTok Creative Center</option>
              <option value="google_transparency">Google Ads Transparency</option>
            </select>
          </div>
          <div className="flex items-center gap-2">
            <input
              value={nicheTags}
              onChange={(e) => setNicheTags(e.target.value)}
              placeholder="Tags (comma-separated)"
              className="flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white"
            />
            <label className="cursor-pointer rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500">
              {busy ? "Adding..." : "Upload Image"}
              <input
                type="file"
                accept="image/*"
                className="hidden"
                disabled={busy}
                onChange={handleFileUpload}
              />
            </label>
          </div>
        </div>

        <form onSubmit={handleUrlImport} className="space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Globe className="h-4 w-4 text-emerald-400" />
            Import Reference Ad by Image URL
          </div>
          <p className="text-xs text-zinc-400">
            Phase 1 accepts manual screenshots or direct image URLs. Automated Meta/TikTok library crawlers plug into this same Inspiration Pool in Phase 2.
          </p>
          <div className="flex gap-2">
            <div className="relative flex-1">
              <LinkIcon className="absolute left-3 top-2.5 h-4 w-4 text-zinc-500" />
              <input
                value={sourceUrl}
                onChange={(e) => setSourceUrl(e.target.value)}
                placeholder="https://example.com/winning-ad.png"
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 pl-9 pr-3 py-2 text-sm text-white"
              />
            </div>
            <button
              type="submit"
              disabled={busy || !sourceUrl.trim()}
              className="rounded-lg bg-zinc-800 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700 disabled:opacity-50"
            >
              Fetch URL
            </button>
          </div>
        </form>

        {error && (
          <div className="lg:col-span-2 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
            {error}
          </div>
        )}
      </div>

      {/* Reference Grid */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {references.map((ref) => {
          const selected = ref.refId === selectedRefId;
          return (
            <div
              key={ref.refId}
              onClick={() => onSelectRef(ref.refId)}
              className={`group cursor-pointer overflow-hidden rounded-2xl border transition ${
                selected
                  ? "border-indigo-500 bg-indigo-500/10"
                  : "border-zinc-800 bg-zinc-900/40 hover:border-zinc-700"
              }`}
            >
              <div className="relative flex h-56 items-center justify-center bg-zinc-950 p-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`/api/files/references/${ref.refId}/${ref.relativePath}`}
                  alt={ref.title}
                  className="max-h-52 max-w-full rounded object-contain"
                />
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    handleDelete(ref.refId);
                  }}
                  className="absolute right-2 top-2 rounded-lg bg-black/70 p-1.5 text-zinc-400 opacity-0 transition hover:text-red-400 group-hover:opacity-100"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="p-3 space-y-2">
                <div className="truncate text-sm font-medium text-white">
                  {ref.title}
                </div>
                <div className="flex items-center justify-between text-xs text-zinc-400">
                  <span>
                    {ref.width}×{ref.height} ({ref.aspectRatio})
                  </span>
                  <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] uppercase">
                    {ref.sourceType}
                  </span>
                </div>
                {selected && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onGoToStudio();
                    }}
                    className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-indigo-600 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
                  >
                    Clone in Draft Studio
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
        {references.length === 0 && (
          <div className="col-span-full rounded-2xl border border-dashed border-zinc-800 p-10 text-center text-sm text-zinc-500">
            No reference ads yet. Upload a screenshot or paste an ad image URL above to begin.
          </div>
        )}
      </div>
    </div>
  );
}
