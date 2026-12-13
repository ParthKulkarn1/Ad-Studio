"use client";

import { useEffect, useState } from "react";
import {
  Wand2,
  Download,
  FolderOpen,
  RefreshCw,
  AlertTriangle,
  Info,
  Cloud,
  Cpu,
} from "lucide-react";
import type {
  BrandProfile,
  DraftRecord,
  ExecutionMode,
  ExportFormatChoice,
  ReferenceAd,
} from "@/lib/types";
import type { SettingsView } from "./SettingsModal";

export function DraftStudioTab({
  brands,
  references,
  drafts,
  selectedBrandId,
  selectedRefId,
  settings,
  onSelectBrand,
  onSelectRef,
  onDraftsChanged,
}: {
  brands: BrandProfile[];
  references: ReferenceAd[];
  drafts: DraftRecord[];
  selectedBrandId: string;
  selectedRefId: string;
  settings: SettingsView;
  onSelectBrand: (id: string) => void;
  onSelectRef: (id: string) => void;
  onDraftsChanged: () => void;
}) {
  const [modeOverride, setModeOverride] = useState<ExecutionMode>(
    settings.executionMode
  );
  const [exportChoice, setExportChoice] = useState<ExportFormatChoice>(
    settings.defaultStaticExport
  );
  const [activeDraftId, setActiveDraftId] = useState<string>(
    drafts[0]?.draftId || ""
  );
  const [generating, setGenerating] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copyEdits, setCopyEdits] = useState<Record<string, string>>({});
  const [revealMessage, setRevealMessage] = useState<string | null>(null);

  useEffect(() => {
    setModeOverride(settings.executionMode);
    setExportChoice(settings.defaultStaticExport);
  }, [settings.executionMode, settings.defaultStaticExport]);

  const activeDraft =
    drafts.find((d) => d.draftId === activeDraftId) || drafts[0] || null;
  const activeBrand =
    brands.find((b) => b.brandId === (activeDraft?.brandId || selectedBrandId)) ||
    brands[0];
  const activeRef =
    references.find((r) => r.refId === (activeDraft?.refId || selectedRefId)) ||
    references[0];

  useEffect(() => {
    if (!activeDraft?.blueprint) return;
    const nextCopy: Record<string, string> = {};
    for (const layer of activeDraft.blueprint.scenes[0]?.layers || []) {
      if (layer.type === "text" || layer.type === "badge") {
        nextCopy[layer.id] = layer.adaptedText || layer.originalText || "";
      }
    }
    setCopyEdits(nextCopy);
  }, [activeDraft?.draftId, activeDraft?.updatedAt]);

  async function handleGenerate() {
    if (!selectedBrandId || !selectedRefId) return;
    setGenerating(true);
    setError(null);
    try {
      const res = await fetch("/api/drafts/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          brandId: selectedBrandId,
          refId: selectedRefId,
          executionMode: modeOverride,
          exportChoice,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to generate draft");
      setActiveDraftId(data.draft.draftId);
      onDraftsChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Generation failed");
    } finally {
      setGenerating(false);
    }
  }

  async function handleRegenerate(payload: {
    action: "swap_product" | "update_copy" | "regenerate_bg" | "switch_export";
    assetId?: string;
    layerUpdates?: Record<string, string>;
    exportChoice?: ExportFormatChoice;
  }) {
    if (!activeDraft) return;
    setUpdating(true);
    try {
      const res = await fetch(`/api/drafts/${activeDraft.draftId}/regenerate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        onDraftsChanged();
      }
    } finally {
      setUpdating(false);
    }
  }

  async function handleRevealFolder() {
    if (!activeDraft) return;
    const res = await fetch(`/api/drafts/${activeDraft.draftId}/reveal`, {
      method: "POST",
    });
    const data = await res.json();
    if (res.ok && data.path) {
      setRevealMessage(`Opened folder: ${data.path}`);
    }
  }

  const productAssets =
    activeBrand?.assets.filter((a) => a.kind === "product_cutout") || [];

  return (
    <div className="space-y-6">
      {/* Generation Control Bar */}
      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-4">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-12 md:items-end">
          <div className="md:col-span-3">
            <label className="mb-1 block text-xs text-zinc-400">Brand Kit</label>
            <select
              value={selectedBrandId}
              onChange={(e) => onSelectBrand(e.target.value)}
              className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white"
            >
              {brands.map((b) => (
                <option key={b.brandId} value={b.brandId}>
                  {b.name}
                </option>
              ))}
              {brands.length === 0 && <option value="">No brands yet</option>}
            </select>
          </div>

          <div className="md:col-span-3">
            <label className="mb-1 block text-xs text-zinc-400">
              Reference Ad
            </label>
            <select
              value={selectedRefId}
              onChange={(e) => onSelectRef(e.target.value)}
              className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white"
            >
              {references.map((r) => (
                <option key={r.refId} value={r.refId}>
                  {r.title} ({r.aspectRatio})
                </option>
              ))}
              {references.length === 0 && (
                <option value="">No reference ads yet</option>
              )}
            </select>
          </div>

          <div className="md:col-span-2">
            <label className="mb-1 block text-xs text-zinc-400">AI Mode</label>
            <div className="grid grid-cols-2 rounded-lg border border-zinc-800 bg-zinc-950 p-0.5">
              <button
                type="button"
                onClick={() => setModeOverride("api")}
                className={`flex items-center justify-center gap-1 rounded-md py-1.5 text-xs font-medium transition ${
                  modeOverride === "api"
                    ? "bg-indigo-600 text-white"
                    : "text-zinc-400 hover:text-white"
                }`}
              >
                <Cloud className="h-3 w-3" /> API
              </button>
              <button
                type="button"
                onClick={() => setModeOverride("local")}
                className={`flex items-center justify-center gap-1 rounded-md py-1.5 text-xs font-medium transition ${
                  modeOverride === "local"
                    ? "bg-emerald-600 text-white"
                    : "text-zinc-400 hover:text-white"
                }`}
              >
                <Cpu className="h-3 w-3" /> Local
              </button>
            </div>
          </div>

          <div className="md:col-span-2">
            <label className="mb-1 block text-xs text-zinc-400">
              Export Format
            </label>
            <select
              value={exportChoice}
              onChange={(e) =>
                setExportChoice(e.target.value as ExportFormatChoice)
              }
              className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white"
            >
              <option value="both">Both (.PSD + .SVG)</option>
              <option value="psd">.PSD only</option>
              <option value="svg">.SVG only</option>
            </select>
          </div>

          <div className="md:col-span-2">
            <button
              onClick={handleGenerate}
              disabled={generating || !selectedBrandId || !selectedRefId}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              <Wand2 className="h-4 w-4" />
              {generating ? "Drafting..." : "Generate Draft"}
            </button>
          </div>
        </div>

        {error && (
          <div className="mt-3 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
            {error}
          </div>
        )}
      </div>

      {/* Side-by-Side Workspace */}
      {activeDraft ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Side-by-Side Visual Comparison */}
          <div className="lg:col-span-8 space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="rounded-2xl border border-zinc-800 bg-zinc-950 p-3">
                <div className="mb-2 flex items-center justify-between text-xs text-zinc-400">
                  <span>Original Reference</span>
                  <span>{activeRef?.aspectRatio}</span>
                </div>
                <div className="flex h-80 items-center justify-center rounded-xl bg-zinc-900/60 p-2">
                  {activeRef && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={`/api/files/references/${activeRef.refId}/${activeRef.relativePath}`}
                      alt={activeRef.title}
                      className="max-h-76 max-w-full rounded object-contain"
                    />
                  )}
                </div>
              </div>

              <div className="rounded-2xl border border-indigo-500/40 bg-zinc-950 p-3">
                <div className="mb-2 flex items-center justify-between text-xs">
                  <span className="font-medium text-indigo-300">
                    Your Brand Draft Preview
                  </span>
                  <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-300">
                    {activeDraft.providerUsed}
                  </span>
                </div>
                <div className="flex h-80 items-center justify-center rounded-xl bg-zinc-900/60 p-2">
                  {activeDraft.artifacts.previewPng ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={`/api/files/drafts/${activeDraft.draftId}/${activeDraft.artifacts.previewPng}?t=${encodeURIComponent(
                        activeDraft.updatedAt
                      )}`}
                      alt="Generated Draft"
                      className="max-h-76 max-w-full rounded object-contain"
                    />
                  ) : (
                    <div className="text-xs text-zinc-500">
                      {activeDraft.error || activeDraft.statusMessage}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Export / Porting Bar */}
            {activeDraft.status === "completed" && (
              <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-white">
                      Export &amp; Port to External Software
                    </h3>
                    <p className="text-xs text-zinc-400">
                      Includes layered files, transparent cutouts, background plate, copy.md, and brand fonts.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <a
                      href={`/api/drafts/${activeDraft.draftId}/download`}
                      className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download ZIP ({activeDraft.exportChoice.toUpperCase()})
                    </a>
                    {activeDraft.artifacts.editablePsd && (
                      <a
                        href={`/api/drafts/${activeDraft.draftId}/download?raw=psd`}
                        className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
                      >
                        .PSD Only
                      </a>
                    )}
                    {activeDraft.artifacts.editableSvg && (
                      <a
                        href={`/api/drafts/${activeDraft.draftId}/download?raw=svg`}
                        className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
                      >
                        .SVG Only
                      </a>
                    )}
                    <button
                      onClick={handleRevealFolder}
                      className="flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
                    >
                      <FolderOpen className="h-3.5 w-3.5 text-amber-400" />
                      Open Local Folder
                    </button>
                  </div>
                </div>
                {revealMessage && (
                  <div className="text-xs text-emerald-400">{revealMessage}</div>
                )}
              </div>
            )}
          </div>

          {/* Pre-Port Inspector & Quick Swaps */}
          <div className="lg:col-span-4 space-y-4">
            {/* Preflight Flags */}
            <div className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-4 space-y-2">
              <div className="text-xs font-medium uppercase tracking-wider text-zinc-400">
                Preflight Checks
              </div>
              {activeDraft.warnings.length === 0 ? (
                <div className="text-xs text-emerald-400">
                  All contrast &amp; character budgets passed cleanly.
                </div>
              ) : (
                <div className="space-y-2">
                  {activeDraft.warnings.map((w, idx) => (
                    <div
                      key={idx}
                      className={`flex items-start gap-2 rounded-lg border p-2 text-xs ${
                        w.severity === "warning"
                          ? "border-amber-500/30 bg-amber-500/10 text-amber-200"
                          : "border-zinc-700 bg-zinc-900 text-zinc-300"
                      }`}
                    >
                      {w.severity === "warning" ? (
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                      ) : (
                        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo-400" />
                      )}
                      <span>{w.message}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Quick Swaps */}
            <div className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-4 space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium uppercase tracking-wider text-zinc-400">
                  Pre-Port Quick Swaps
                </span>
                <button
                  disabled={updating}
                  onClick={() => handleRegenerate({ action: "regenerate_bg" })}
                  className="flex items-center gap-1 rounded-md border border-zinc-700 px-2 py-1 text-[11px] text-zinc-300 hover:bg-zinc-800"
                >
                  <RefreshCw className="h-3 w-3" /> Flip BG Tone
                </button>
              </div>

              {productAssets.length > 0 && (
                <div>
                  <label className="mb-1 block text-xs text-zinc-400">
                    Swap Product Cutout
                  </label>
                  <select
                    onChange={(e) =>
                      handleRegenerate({
                        action: "swap_product",
                        assetId: e.target.value,
                      })
                    }
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-white"
                  >
                    {productAssets.map((a) => (
                      <option key={a.assetId} value={a.assetId}>
                        {a.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="space-y-2">
                <label className="block text-xs text-zinc-400">
                  Quick Copy Tweaks
                </label>
                {Object.entries(copyEdits).map(([layerId, val]) => (
                  <div key={layerId}>
                    <div className="mb-0.5 text-[11px] text-zinc-500">
                      {layerId}
                    </div>
                    <input
                      value={val}
                      onChange={(e) =>
                        setCopyEdits({ ...copyEdits, [layerId]: e.target.value })
                      }
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-white"
                    />
                  </div>
                ))}
                <button
                  disabled={updating}
                  onClick={() =>
                    handleRegenerate({
                      action: "update_copy",
                      layerUpdates: copyEdits,
                    })
                  }
                  className="w-full rounded-lg bg-zinc-800 py-1.5 text-xs font-medium text-white hover:bg-zinc-700 disabled:opacity-50"
                >
                  {updating ? "Re-rendering..." : "Apply Copy & Re-Package"}
                </button>
              </div>
            </div>

            {/* Recent Drafts Switcher */}
            {drafts.length > 1 && (
              <div className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-4 space-y-2">
                <div className="text-xs font-medium uppercase tracking-wider text-zinc-400">
                  Recent Drafts
                </div>
                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  {drafts.map((d) => (
                    <button
                      key={d.draftId}
                      onClick={() => setActiveDraftId(d.draftId)}
                      className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs ${
                        d.draftId === activeDraft.draftId
                          ? "bg-indigo-600/20 text-indigo-300 border border-indigo-500/40"
                          : "bg-zinc-950 text-zinc-400 hover:text-white"
                      }`}
                    >
                      <span>{d.draftId}</span>
                      <span className="uppercase text-[10px]">
                        {d.executionMode} • {d.exportChoice}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="rounded-2xl border border-dashed border-zinc-800 p-12 text-center text-sm text-zinc-500">
          Select a Brand Kit and Reference Ad above, choose API or Local mode, and click{" "}
          <span className="text-zinc-300 font-medium">Generate Draft</span>.
        </div>
      )}
    </div>
  );
}
