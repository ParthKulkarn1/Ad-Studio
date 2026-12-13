"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Layers,
  Image as ImageIcon,
  Wand2,
  Package,
  Settings,
  Cloud,
  Cpu,
  Download,
  FolderOpen,
} from "lucide-react";
import type { BrandProfile, DraftRecord, ExecutionMode, ReferenceAd } from "@/lib/types";
import { BrandKitTab } from "@/components/BrandKitTab";
import { ReferencesTab } from "@/components/ReferencesTab";
import { DraftStudioTab } from "@/components/DraftStudioTab";
import { SettingsModal, type SettingsView } from "@/components/SettingsModal";

type TabId = "brands" | "references" | "studio" | "exports";

export default function HomePage() {
  const [tab, setTab] = useState<TabId>("brands");
  const [brands, setBrands] = useState<BrandProfile[]>([]);
  const [references, setReferences] = useState<ReferenceAd[]>([]);
  const [drafts, setDrafts] = useState<DraftRecord[]>([]);
  const [settings, setSettings] = useState<SettingsView | null>(null);
  const [showSettings, setShowSettings] = useState(false);

  const [selectedBrandId, setSelectedBrandId] = useState("");
  const [selectedRefId, setSelectedRefId] = useState("");

  const refreshAll = useCallback(async () => {
    const [bRes, rRes, dRes, sRes] = await Promise.all([
      fetch("/api/brands"),
      fetch("/api/references"),
      fetch("/api/drafts"),
      fetch("/api/settings"),
    ]);
    const [bData, rData, dData, sData] = await Promise.all([
      bRes.json(),
      rRes.json(),
      dRes.json(),
      sRes.json(),
    ]);
    const nextBrands: BrandProfile[] = bData.brands || [];
    const nextRefs: ReferenceAd[] = rData.references || [];
    setBrands(nextBrands);
    setReferences(nextRefs);
    setDrafts(dData.drafts || []);
    setSettings(sData);

    setSelectedBrandId((prev) =>
      prev && nextBrands.some((b) => b.brandId === prev)
        ? prev
        : nextBrands[0]?.brandId || ""
    );
    setSelectedRefId((prev) =>
      prev && nextRefs.some((r) => r.refId === prev)
        ? prev
        : nextRefs[0]?.refId || ""
    );
  }, []);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  async function toggleGlobalMode(nextMode: ExecutionMode) {
    const res = await fetch("/api/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ executionMode: nextMode }),
    });
    if (res.ok) {
      setSettings(await res.json());
    }
  }

  return (
    <div className="min-h-screen bg-[#090b10] text-zinc-100">
      {/* Top Studio Header */}
      <header className="sticky top-0 z-30 border-b border-zinc-800/80 bg-[#090b10]/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-5 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 font-bold text-white">
              AS
            </div>
            <div>
              <h1 className="text-sm font-semibold text-white">
                Ad Studio <span className="text-zinc-500 font-normal">• Local Phase 2</span>
              </h1>
              <p className="text-[11px] text-zinc-400">
                Brand Kits + Ad Crawlers + Static &amp; Carousel PSD / SVG Bundles
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {/* Persistent API vs Local Switch */}
            {settings && (
              <div className="flex items-center rounded-xl border border-zinc-800 bg-zinc-900 p-1">
                <button
                  onClick={() => toggleGlobalMode("api")}
                  className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                    settings.executionMode === "api"
                      ? "bg-indigo-600 text-white"
                      : "text-zinc-400 hover:text-white"
                  }`}
                >
                  <Cloud className="h-3.5 w-3.5" />
                  API
                </button>
                <button
                  onClick={() => toggleGlobalMode("local")}
                  className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                    settings.executionMode === "local"
                      ? "bg-emerald-600 text-white"
                      : "text-zinc-400 hover:text-white"
                  }`}
                >
                  <Cpu className="h-3.5 w-3.5" />
                  Local
                </button>
              </div>
            )}

            <button
              onClick={() => setShowSettings(true)}
              className="flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-300 hover:border-zinc-700 hover:text-white"
            >
              <Settings className="h-3.5 w-3.5" />
              Settings
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="mx-auto flex max-w-7xl gap-1 px-5">
          {[
            { id: "brands", label: "1. Brand Kits", icon: Layers, count: brands.length },
            {
              id: "references",
              label: "2. Ad References",
              icon: ImageIcon,
              count: references.length,
            },
            { id: "studio", label: "3. Draft Studio", icon: Wand2 },
            {
              id: "exports",
              label: "4. Exports Library",
              icon: Package,
              count: drafts.length,
            },
          ].map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setTab(item.id as TabId)}
                className={`flex items-center gap-2 border-b-2 px-4 py-2.5 text-xs font-medium transition ${
                  active
                    ? "border-indigo-500 text-white"
                    : "border-transparent text-zinc-400 hover:text-zinc-200"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
                {typeof item.count === "number" && (
                  <span className="rounded-full bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-300">
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-7xl px-5 py-6">
        {tab === "brands" && (
          <BrandKitTab
            brands={brands}
            selectedBrandId={selectedBrandId}
            onSelectBrand={setSelectedBrandId}
            onBrandsChanged={refreshAll}
          />
        )}

        {tab === "references" && (
          <ReferencesTab
            references={references}
            selectedRefId={selectedRefId}
            selectedBrandId={selectedBrandId}
            onSelectRef={setSelectedRefId}
            onReferencesChanged={refreshAll}
            onGoToStudio={() => setTab("studio")}
          />
        )}

        {tab === "studio" && settings && (
          <DraftStudioTab
            brands={brands}
            references={references}
            drafts={drafts}
            selectedBrandId={selectedBrandId}
            selectedRefId={selectedRefId}
            settings={settings}
            onSelectBrand={setSelectedBrandId}
            onSelectRef={setSelectedRefId}
            onDraftsChanged={refreshAll}
          />
        )}

        {tab === "exports" && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {drafts.map((d) => (
              <div
                key={d.draftId}
                className="overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900/40"
              >
                <div className="flex h-52 items-center justify-center bg-zinc-950 p-2">
                  {d.artifacts.previewPng ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={`/api/files/drafts/${d.draftId}/${d.artifacts.previewPng}`}
                      alt={d.draftId}
                      className="max-h-48 max-w-full rounded object-contain"
                    />
                  ) : (
                    <span className="text-xs text-zinc-500">{d.status}</span>
                  )}
                </div>
                <div className="p-4 space-y-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-white">{d.draftId}</span>
                    <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-300">
                      {d.providerUsed}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <a
                      href={`/api/drafts/${d.draftId}/download`}
                      className="flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
                    >
                      <Download className="h-3.5 w-3.5" /> ZIP
                    </a>
                    {d.artifacts.editablePsd && (
                      <a
                        href={`/api/drafts/${d.draftId}/download?raw=psd`}
                        className="rounded-lg border border-zinc-700 px-2.5 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800"
                      >
                        .PSD
                      </a>
                    )}
                    {d.artifacts.editableSvg && (
                      <a
                        href={`/api/drafts/${d.draftId}/download?raw=svg`}
                        className="rounded-lg border border-zinc-700 px-2.5 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800"
                      >
                        .SVG
                      </a>
                    )}
                    <button
                      onClick={() =>
                        fetch(`/api/drafts/${d.draftId}/reveal`, { method: "POST" })
                      }
                      className="flex items-center gap-1 rounded-lg border border-zinc-700 px-2.5 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800"
                    >
                      <FolderOpen className="h-3.5 w-3.5 text-amber-400" />
                      Folder
                    </button>
                  </div>
                </div>
              </div>
            ))}
            {drafts.length === 0 && (
              <div className="col-span-full rounded-2xl border border-dashed border-zinc-800 p-12 text-center text-sm text-zinc-500">
                No exported drafts yet. Generate your first draft in Draft Studio.
              </div>
            )}
          </div>
        )}
      </main>

      {showSettings && settings && (
        <SettingsModal
          settings={settings}
          onClose={() => setShowSettings(false)}
          onSaved={(next) => setSettings(next)}
        />
      )}
    </div>
  );
}
