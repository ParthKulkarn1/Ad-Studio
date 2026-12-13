"use client";

import { useMemo, useState } from "react";
import {
  Upload,
  Link as LinkIcon,
  Trash2,
  ArrowRight,
  Globe,
  Radar,
  Search,
  Layers,
  CheckSquare,
  Square,
  Sparkles,
  Clock,
} from "lucide-react";
import type { AdSourceType, ReferenceAd } from "@/lib/types";

type CrawlSource = "meta_library" | "tiktok_center" | "google_transparency";

export function ReferencesTab({
  references,
  selectedRefId,
  selectedBrandId,
  onSelectRef,
  onReferencesChanged,
  onGoToStudio,
}: {
  references: ReferenceAd[];
  selectedRefId: string;
  selectedBrandId: string;
  onSelectRef: (id: string) => void;
  onReferencesChanged: () => void;
  onGoToStudio: () => void;
}) {
  // Manual / Carousel upload state
  const [title, setTitle] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [sourceType, setSourceType] = useState<AdSourceType>("upload");
  const [nicheTags, setNicheTags] = useState("skincare, hero-product");
  const [daysActiveInput, setDaysActiveInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Automated crawler state
  const [crawlSource, setCrawlSource] = useState<CrawlSource>("meta_library");
  const [crawlQuery, setCrawlQuery] = useState("");
  const [crawlCountry, setCrawlCountry] = useState("US");
  const [crawlFormat, setCrawlFormat] = useState<"all" | "static" | "carousel">(
    "all"
  );
  const [crawling, setCrawling] = useState(false);
  const [crawlNotice, setCrawlNotice] = useState<string | null>(null);

  // Inspiration Pool filters & batch selection
  const [filterFormat, setFilterFormat] = useState<"all" | "static" | "carousel">(
    "all"
  );
  const [filterSource, setFilterSource] = useState<string>("all");
  const [minScore, setMinScore] = useState<number>(0);
  const [searchText, setSearchText] = useState("");
  const [batchIds, setBatchIds] = useState<string[]>([]);
  const [batchCloning, setBatchCloning] = useState(false);

  const filteredRefs = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return references.filter((r) => {
      if (filterFormat !== "all" && r.format !== filterFormat) return false;
      if (filterSource !== "all" && r.sourceType !== filterSource) return false;
      if (minScore > 0 && (r.qualityScore ?? r.reproducibilityScore ?? 0) < minScore) {
        return false;
      }
      if (q) {
        const hay = `${r.title} ${r.advertiserName || ""} ${r.nicheTags.join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [references, filterFormat, filterSource, minScore, searchText]);

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    setBusy(true);
    setError(null);
    setCrawlNotice(null);
    try {
      const fd = new FormData();
      for (const f of files) {
        fd.append("files", f);
      }
      fd.append("title", title || (files.length > 1 ? "" : files[0].name));
      fd.append("sourceType", sourceType);
      fd.append("nicheTags", nicheTags);
      if (daysActiveInput.trim()) {
        fd.append("daysActive", daysActiveInput.trim());
      }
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
    const lines = sourceUrl
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;
    setBusy(true);
    setError(null);
    setCrawlNotice(null);
    try {
      const res = await fetch("/api/references", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceUrls: lines,
          title:
            title ||
            (lines.length > 1
              ? `Carousel URL Reference (${lines.length} slides)`
              : "URL Reference Ad"),
          sourceType: "url",
          daysActive: daysActiveInput ? Number(daysActiveInput) : undefined,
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

  async function handleCrawl(e: React.FormEvent) {
    e.preventDefault();
    if (!crawlQuery.trim()) return;
    setCrawling(true);
    setError(null);
    setCrawlNotice(null);
    try {
      const res = await fetch("/api/sources/crawl", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source: crawlSource,
          query: crawlQuery.trim(),
          country: crawlCountry,
          format: crawlFormat,
          activeOnly: true,
          limit: 6,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Crawl failed");

      const parts = [
        data.providerNotes,
        data.ingested?.length ? `Added ${data.ingested.length} new ad(s).` : "",
        data.skippedDuplicates?.length
          ? `Skipped ${data.skippedDuplicates.length} duplicate(s) via pHash.`
          : "",
      ].filter(Boolean);
      setCrawlNotice(parts.join(" "));
      if (data.ingested?.[0]?.refId) {
        onSelectRef(data.ingested[0].refId);
      }
      onReferencesChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Crawl failed");
    } finally {
      setCrawling(false);
    }
  }

  async function handleDelete(refId: string) {
    await fetch(`/api/references/${refId}`, { method: "DELETE" });
    setBatchIds((prev) => prev.filter((id) => id !== refId));
    onReferencesChanged();
  }

  function toggleBatch(refId: string) {
    setBatchIds((prev) =>
      prev.includes(refId) ? prev.filter((id) => id !== refId) : [...prev, refId]
    );
  }

  async function handleBatchClone() {
    if (!selectedBrandId || batchIds.length === 0) return;
    setBatchCloning(true);
    setError(null);
    try {
      const res = await fetch("/api/drafts/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          brandId: selectedBrandId,
          refIds: batchIds,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Batch generation failed");
      setBatchIds([]);
      onReferencesChanged();
      onGoToStudio();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Batch generation failed");
    } finally {
      setBatchCloning(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Automated Ad Source Crawler */}
      <form
        onSubmit={handleCrawl}
        className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-5 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Radar className="h-4 w-4 text-amber-400" />
            Automated Ad Library Crawler (Phase 2)
          </div>
          <span className="text-[11px] text-zinc-400">
            Auto-computes pHash deduplication, longevity score, and VLM reproducibility score
          </span>
        </div>

        <div className="grid grid-cols-1 gap-2 md:grid-cols-12">
          <select
            value={crawlSource}
            onChange={(e) => setCrawlSource(e.target.value as CrawlSource)}
            className="md:col-span-3 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white"
          >
            <option value="meta_library">Meta Ad Library</option>
            <option value="tiktok_center">TikTok Creative Center</option>
            <option value="google_transparency">Google Ads Transparency</option>
          </select>

          <input
            value={crawlQuery}
            onChange={(e) => setCrawlQuery(e.target.value)}
            placeholder="Keyword, advertiser name, or ad snapshot URL..."
            className="md:col-span-4 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white"
          />

          <select
            value={crawlCountry}
            onChange={(e) => setCrawlCountry(e.target.value)}
            className="md:col-span-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-2 text-sm text-white"
          >
            <option value="US">US</option>
            <option value="GB">GB</option>
            <option value="CA">CA</option>
            <option value="AU">AU</option>
            <option value="ALL">ALL</option>
          </select>

          <select
            value={crawlFormat}
            onChange={(e) =>
              setCrawlFormat(e.target.value as "all" | "static" | "carousel")
            }
            className="md:col-span-2 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white"
          >
            <option value="all">Static + Carousel</option>
            <option value="static">Static Only</option>
            <option value="carousel">Carousel Only</option>
          </select>

          <button
            type="submit"
            disabled={crawling || !crawlQuery.trim()}
            className="md:col-span-2 rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-500 disabled:opacity-50"
          >
            {crawling ? "Crawling..." : "Crawl & Score"}
          </button>
        </div>

        {crawlNotice && (
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
            {crawlNotice}
          </div>
        )}
      </form>

      {/* Manual / Carousel Upload + Direct URL Ingest */}
      <div className="grid grid-cols-1 gap-4 rounded-2xl border border-zinc-800 bg-zinc-900/40 p-5 lg:grid-cols-2">
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Upload className="h-4 w-4 text-indigo-400" />
              Upload Static or Multi-Slide Carousel
            </div>
            <span className="text-[11px] text-zinc-400">
              Select 2+ images for Carousel
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2">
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
            <input
              type="number"
              min={0}
              value={daysActiveInput}
              onChange={(e) => setDaysActiveInput(e.target.value)}
              placeholder="Days active"
              className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white"
            />
          </div>
          <div className="flex items-center gap-2">
            <input
              value={nicheTags}
              onChange={(e) => setNicheTags(e.target.value)}
              placeholder="Tags (comma-separated)"
              className="flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white"
            />
            <label className="cursor-pointer rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500">
              {busy ? "Adding..." : "Upload Image(s)"}
              <input
                type="file"
                accept="image/*"
                multiple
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
            Import Ad or Carousel Slide URL(s)
          </div>
          <p className="text-xs text-zinc-400">
            Paste a direct image/ad URL, or put multiple image URLs (one per line) to import an ordered carousel.
          </p>
          <div className="flex gap-2 items-start">
            <div className="relative flex-1">
              <LinkIcon className="absolute left-3 top-2.5 h-4 w-4 text-zinc-500" />
              <textarea
                rows={2}
                value={sourceUrl}
                onChange={(e) => setSourceUrl(e.target.value)}
                placeholder="https://example.com/slide-1.png&#10;https://example.com/slide-2.png"
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 pl-9 pr-3 py-2 text-sm text-white"
              />
            </div>
            <button
              type="submit"
              disabled={busy || !sourceUrl.trim()}
              className="rounded-lg bg-zinc-800 px-4 py-2.5 text-sm font-medium text-white hover:bg-zinc-700 disabled:opacity-50"
            >
              Fetch URL(s)
            </button>
          </div>
        </form>

        {error && (
          <div className="lg:col-span-2 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
            {error}
          </div>
        )}
      </div>

      {/* Inspiration Pool Filter & Batch Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/40 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-500" />
            <input
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Filter title, advertiser, tag..."
              className="rounded-lg border border-zinc-800 bg-zinc-950 pl-8 pr-3 py-1.5 text-xs text-white"
            />
          </div>

          <select
            value={filterFormat}
            onChange={(e) =>
              setFilterFormat(e.target.value as "all" | "static" | "carousel")
            }
            className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-white"
          >
            <option value="all">All Formats</option>
            <option value="static">Static</option>
            <option value="carousel">Carousel</option>
          </select>

          <select
            value={filterSource}
            onChange={(e) => setFilterSource(e.target.value)}
            className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-white"
          >
            <option value="all">All Sources</option>
            <option value="upload">Manual Upload</option>
            <option value="url">URL Import</option>
            <option value="meta_library">Meta Ad Library</option>
            <option value="tiktok_center">TikTok Creative</option>
            <option value="google_transparency">Google Transparency</option>
          </select>

          <select
            value={minScore}
            onChange={(e) => setMinScore(Number(e.target.value))}
            className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-white"
          >
            <option value={0}>Any Score</option>
            <option value={7}>Quality ≥ 7.0</option>
            <option value={8}>Quality ≥ 8.0</option>
          </select>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs text-zinc-400">
            Showing {filteredRefs.length} of {references.length}
          </span>
          {batchIds.length > 0 && (
            <button
              onClick={handleBatchClone}
              disabled={batchCloning || !selectedBrandId}
              className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {batchCloning
                ? `Cloning ${batchIds.length}...`
                : `Batch Clone (${batchIds.length})`}
            </button>
          )}
        </div>
      </div>

      {/* Reference Grid */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {filteredRefs.map((ref) => {
          const selected = ref.refId === selectedRefId;
          const inBatch = batchIds.includes(ref.refId);
          const slideCount = ref.slides?.length ?? 1;
          const quality = ref.qualityScore ?? ref.reproducibilityScore;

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

                {/* Batch Checkbox */}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleBatch(ref.refId);
                  }}
                  title="Select for batch clone"
                  className="absolute left-2 top-2 rounded-lg bg-black/70 p-1.5 text-zinc-300 hover:text-white"
                >
                  {inBatch ? (
                    <CheckSquare className="h-4 w-4 text-indigo-400" />
                  ) : (
                    <Square className="h-4 w-4" />
                  )}
                </button>

                {/* Carousel Slide Badge */}
                {ref.format === "carousel" && (
                  <span className="absolute bottom-2 left-2 flex items-center gap-1 rounded-md bg-indigo-600/90 px-2 py-0.5 text-[10px] font-semibold text-white">
                    <Layers className="h-3 w-3" />
                    Carousel • {slideCount} slides
                  </span>
                )}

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
                <div className="flex flex-wrap items-center justify-between gap-1 text-xs text-zinc-400">
                  <span>
                    {ref.width}×{ref.height} ({ref.aspectRatio})
                  </span>
                  <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] uppercase">
                    {ref.sourceType}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  {typeof quality === "number" && (
                    <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-emerald-300 border border-emerald-500/30">
                      Score {quality.toFixed(1)}/10
                    </span>
                  )}
                  {typeof ref.daysActive === "number" && (
                    <span className="flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-amber-300 border border-amber-500/30">
                      <Clock className="h-2.5 w-2.5" />
                      {ref.daysActive}d active
                    </span>
                  )}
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
        {filteredRefs.length === 0 && (
          <div className="col-span-full rounded-2xl border border-dashed border-zinc-800 p-10 text-center text-sm text-zinc-500">
            No reference ads match the current filters. Upload static or carousel images, paste URLs, or crawl an ad library above.
          </div>
        )}
      </div>
    </div>
  );
}
