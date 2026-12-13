"use client";

import { useState } from "react";
import { X, Cpu, Cloud, Save } from "lucide-react";
import type { AppSettings, ExecutionMode, ExportFormatChoice } from "@/lib/types";

export interface SettingsView extends AppSettings {
  hasGeminiKey?: boolean;
  hasMetaToken?: boolean;
  hasSearchApiKey?: boolean;
}

export function SettingsModal({
  settings,
  onClose,
  onSaved,
}: {
  settings: SettingsView;
  onClose: () => void;
  onSaved: (next: SettingsView) => void;
}) {
  const [form, setForm] = useState<SettingsView>(settings);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save settings");
      onSaved(data);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="w-full max-w-2xl rounded-2xl border border-zinc-800 bg-zinc-950 p-6 shadow-2xl">
        <div className="mb-5 flex items-center justify-between border-b border-zinc-800 pb-3">
          <div>
            <h2 className="text-lg font-semibold text-white">
              Studio Engine & Export Settings
            </h2>
            <p className="text-xs text-zinc-400">
              Switch between Cloud APIs (default) and Local models, plus default export formats.
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSave} className="space-y-5 max-h-[75vh] overflow-y-auto pr-1">
          {/* Execution Mode Switch */}
          <div>
            <label className="mb-2 block text-xs font-medium uppercase tracking-wider text-zinc-400">
              Default Execution Mode
            </label>
            <div className="grid grid-cols-2 gap-3">
              {(["api", "local"] as ExecutionMode[]).map((mode) => {
                const active = form.executionMode === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setForm({ ...form, executionMode: mode })}
                    className={`flex items-center gap-3 rounded-xl border p-3 text-left transition ${
                      active
                        ? "border-indigo-500 bg-indigo-500/10 text-white"
                        : "border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:border-zinc-700"
                    }`}
                  >
                    {mode === "api" ? (
                      <Cloud className="h-5 w-5 text-indigo-400" />
                    ) : (
                      <Cpu className="h-5 w-5 text-emerald-400" />
                    )}
                    <div>
                      <div className="text-sm font-medium">
                        {mode === "api" ? "Cloud API (Default)" : "Local Engine"}
                      </div>
                      <div className="text-xs text-zinc-400">
                        {mode === "api"
                          ? "Gemini Vision & Image APIs"
                          : "Ollama Vision / Local Studio"}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* API Settings */}
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-4 space-y-3">
            <h3 className="text-sm font-medium text-indigo-300">
              Cloud API Configuration (Gemini)
            </h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs text-zinc-400">
                  Gemini API Key
                </label>
                <input
                  type="password"
                  value={form.geminiApiKey}
                  onChange={(e) => setForm({ ...form, geminiApiKey: e.target.value })}
                  placeholder="AIza..."
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-zinc-400">
                  Vision / Blueprint Model
                </label>
                <input
                  type="text"
                  value={form.geminiVisionModel}
                  onChange={(e) =>
                    setForm({ ...form, geminiVisionModel: e.target.value })
                  }
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-zinc-400">
                  Background Scene Model
                </label>
                <input
                  type="text"
                  value={form.geminiImageModel}
                  onChange={(e) =>
                    setForm({ ...form, geminiImageModel: e.target.value })
                  }
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Local Engine Settings */}
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-4 space-y-3">
            <h3 className="text-sm font-medium text-emerald-300">
              Local Model Configuration (Ollama / ComfyUI)
            </h3>
            <p className="text-xs text-zinc-400">
              If Ollama is offline, Local Mode automatically falls back to the built-in deterministic studio analyzer so you can still generate layered PSD &amp; SVG drafts offline.
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-zinc-400">
                  Ollama Base URL
                </label>
                <input
                  type="text"
                  value={form.localOllamaUrl}
                  onChange={(e) =>
                    setForm({ ...form, localOllamaUrl: e.target.value })
                  }
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-zinc-400">
                  Local Vision Model
                </label>
                <input
                  type="text"
                  value={form.localVisionModel}
                  onChange={(e) =>
                    setForm({ ...form, localVisionModel: e.target.value })
                  }
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Phase 2 Ad Source Connectors */}
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-4 space-y-3">
            <h3 className="text-sm font-medium text-amber-300">
              Ad Source Connectors (Meta / TikTok / Google)
            </h3>
            <p className="text-xs text-zinc-400">
              Optional API credentials for automated keyword crawling. Direct ad/image URL imports and multi-slide carousel uploads work without any connector keys.
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-zinc-400">
                  Meta Ad Library Token
                </label>
                <input
                  type="password"
                  value={form.metaAdLibraryToken || ""}
                  onChange={(e) =>
                    setForm({ ...form, metaAdLibraryToken: e.target.value })
                  }
                  placeholder="EAAB..."
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-zinc-400">
                  SearchApi Key (Meta / TikTok / Google)
                </label>
                <input
                  type="password"
                  value={form.searchApiKey || ""}
                  onChange={(e) =>
                    setForm({ ...form, searchApiKey: e.target.value })
                  }
                  placeholder="searchapi_..."
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Default Export Formats */}
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-4 space-y-3">
            <h3 className="text-sm font-medium text-zinc-200">
              Default Export Formats
            </h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-zinc-400">
                  Static Image Format
                </label>
                <select
                  value={form.defaultStaticExport}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      defaultStaticExport: e.target.value as ExportFormatChoice,
                    })
                  }
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white"
                >
                  <option value="both">Both (.PSD + .SVG) — Recommended</option>
                  <option value="psd">Photoshop Layered (.PSD only)</option>
                  <option value="svg">Vector Editable (.SVG only)</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs text-zinc-400">
                  Video Timeline Format (Phase 3)
                </label>
                <select
                  value={form.defaultVideoExport}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      defaultVideoExport: e.target
                        .value as AppSettings["defaultVideoExport"],
                    })
                  }
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white"
                >
                  <option value="both">Both (.FCPXML + .OTIO)</option>
                  <option value="fcpxml">Premiere / Resolve (.FCPXML)</option>
                  <option value="otio">OpenTimelineIO (.OTIO)</option>
                </select>
              </div>
            </div>
          </div>

          {error && (
            <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-zinc-800 px-4 py-2 text-sm text-zinc-300 hover:bg-zinc-900"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              {saving ? "Saving..." : "Save Settings"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
