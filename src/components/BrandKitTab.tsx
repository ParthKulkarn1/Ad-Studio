"use client";

import { useState } from "react";
import { Plus, Upload, Trash2, Sparkles, Palette } from "lucide-react";
import type { AssetKind, BrandProfile } from "@/lib/types";

export function BrandKitTab({
  brands,
  selectedBrandId,
  onSelectBrand,
  onBrandsChanged,
}: {
  brands: BrandProfile[];
  selectedBrandId: string;
  onSelectBrand: (id: string) => void;
  onBrandsChanged: () => void;
}) {
  const [showCreate, setShowCreate] = useState(brands.length === 0);
  const [name, setName] = useState("");
  const [tagline, setTagline] = useState("");
  const [voice, setVoice] = useState("Clear, modern, benefit-driven.");
  const [valuePropsText, setValuePropsText] = useState(
    "Clinically proven results\nClean ingredients\n30-day money-back guarantee"
  );
  const [ctaDefault, setCtaDefault] = useState("Shop Now");
  const [primary, setPrimary] = useState("#1B3B36");
  const [secondary, setSecondary] = useState("#F4EFEA");
  const [accent, setAccent] = useState("#D97757");
  const [displayFamily, setDisplayFamily] = useState("Georgia");
  const [bodyFamily, setBodyFamily] = useState("Arial");
  const [creating, setCreating] = useState(false);

  const [uploadKind, setUploadKind] = useState<AssetKind>("product_cutout");
  const [uploadLabel, setUploadLabel] = useState("");
  const [uploading, setUploading] = useState(false);

  const activeBrand =
    brands.find((b) => b.brandId === selectedBrandId) || brands[0] || null;

  async function handleCreateBrand(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setCreating(true);
    try {
      const res = await fetch("/api/brands", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          tagline,
          voice,
          valueProps: valuePropsText
            .split("\n")
            .map((v) => v.trim())
            .filter(Boolean),
          ctaDefault,
          palette: {
            primary,
            secondary,
            accent,
            background: "#FFFFFF",
            textDark: "#111827",
            textLight: "#FFFFFF",
          },
          fonts: { displayFamily, bodyFamily },
        }),
      });
      const data = await res.json();
      if (res.ok && data.brand) {
        setName("");
        setTagline("");
        setShowCreate(false);
        onSelectBrand(data.brand.brandId);
        onBrandsChanged();
      }
    } finally {
      setCreating(false);
    }
  }

  async function handleUploadAsset(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !activeBrand) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("kind", uploadKind);
      fd.append("label", uploadLabel || file.name);
      if (uploadKind === "logo") fd.append("variant", "light_bg");

      const res = await fetch(`/api/brands/${activeBrand.brandId}/assets`, {
        method: "POST",
        body: fd,
      });
      if (res.ok) {
        setUploadLabel("");
        onBrandsChanged();
      }
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  }

  async function handleDeleteBrand(brandId: string) {
    await fetch(`/api/brands/${brandId}`, { method: "DELETE" });
    onBrandsChanged();
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Left Sidebar: Brand List */}
      <div className="lg:col-span-4 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-white">Brand Kits</h2>
          <button
            onClick={() => setShowCreate((s) => !s)}
            className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
          >
            <Plus className="h-3.5 w-3.5" />
            New Brand
          </button>
        </div>

        <div className="space-y-2">
          {brands.map((b) => {
            const active = activeBrand?.brandId === b.brandId;
            return (
              <div
                key={b.brandId}
                onClick={() => onSelectBrand(b.brandId)}
                className={`cursor-pointer rounded-xl border p-3.5 transition ${
                  active
                    ? "border-indigo-500 bg-indigo-500/10"
                    : "border-zinc-800 bg-zinc-900/50 hover:border-zinc-700"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-medium text-white">{b.name}</div>
                    <div className="text-xs text-zinc-400">
                      {b.assets.length} assets • {b.valueProps.length} value props
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <span
                      className="h-4 w-4 rounded-full border border-white/20"
                      style={{ backgroundColor: b.palette.primary }}
                    />
                    <span
                      className="h-4 w-4 rounded-full border border-white/20"
                      style={{ backgroundColor: b.palette.accent }}
                    />
                  </div>
                </div>
              </div>
            );
          })}
          {brands.length === 0 && (
            <div className="rounded-xl border border-dashed border-zinc-800 p-6 text-center text-xs text-zinc-400">
              No brands yet. Create your first Brand Kit to upload logos, products, and fonts.
            </div>
          )}
        </div>
      </div>

      {/* Right Workspace */}
      <div className="lg:col-span-8 space-y-6">
        {showCreate && (
          <form
            onSubmit={handleCreateBrand}
            className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5 space-y-4"
          >
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Sparkles className="h-4 w-4 text-indigo-400" />
              Create Brand Profile
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-zinc-400">
                  Company / Brand Name *
                </label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Aura Botanicals"
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-zinc-400">
                  Default CTA Text
                </label>
                <input
                  value={ctaDefault}
                  onChange={(e) => setCtaDefault(e.target.value)}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs text-zinc-400">Tagline</label>
                <input
                  value={tagline}
                  onChange={(e) => setTagline(e.target.value)}
                  placeholder="Science-backed daily barrier repair."
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs text-zinc-400">
                  Value Propositions (one per line)
                </label>
                <textarea
                  rows={3}
                  value={valuePropsText}
                  onChange={(e) => setValuePropsText(e.target.value)}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs text-zinc-400">
                  Tone &amp; Copy Voice
                </label>
                <input
                  value={voice}
                  onChange={(e) => setVoice(e.target.value)}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-zinc-400">
                  Display Font Family
                </label>
                <input
                  value={displayFamily}
                  onChange={(e) => setDisplayFamily(e.target.value)}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-zinc-400">
                  Body Font Family
                </label>
                <input
                  value={bodyFamily}
                  onChange={(e) => setBodyFamily(e.target.value)}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4 pt-1">
              <label className="flex items-center gap-2 text-xs text-zinc-300">
                <Palette className="h-3.5 w-3.5 text-zinc-400" />
                Primary
                <input
                  type="color"
                  value={primary}
                  onChange={(e) => setPrimary(e.target.value)}
                  className="h-7 w-10 cursor-pointer rounded bg-transparent"
                />
              </label>
              <label className="flex items-center gap-2 text-xs text-zinc-300">
                Secondary
                <input
                  type="color"
                  value={secondary}
                  onChange={(e) => setSecondary(e.target.value)}
                  className="h-7 w-10 cursor-pointer rounded bg-transparent"
                />
              </label>
              <label className="flex items-center gap-2 text-xs text-zinc-300">
                Accent / CTA
                <input
                  type="color"
                  value={accent}
                  onChange={(e) => setAccent(e.target.value)}
                  className="h-7 w-10 cursor-pointer rounded bg-transparent"
                />
              </label>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="submit"
                disabled={creating}
                className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
              >
                {creating ? "Creating..." : "Create Brand Kit"}
              </button>
            </div>
          </form>
        )}

        {activeBrand && (
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-5 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-zinc-800 pb-4">
              <div>
                <h3 className="text-lg font-semibold text-white">
                  {activeBrand.name}
                </h3>
                <p className="text-xs text-zinc-400">
                  {activeBrand.tagline || activeBrand.voice}
                </p>
              </div>
              <button
                onClick={() => handleDeleteBrand(activeBrand.brandId)}
                className="flex items-center gap-1 rounded-lg border border-zinc-800 px-2.5 py-1.5 text-xs text-zinc-400 hover:border-red-500/40 hover:text-red-400"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete Brand
              </button>
            </div>

            {/* Asset Uploader */}
            <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4 space-y-3">
              <div className="text-xs font-medium uppercase tracking-wider text-zinc-400">
                Upload Brand Graphics &amp; Fonts
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <select
                  value={uploadKind}
                  onChange={(e) => setUploadKind(e.target.value as AssetKind)}
                  className="rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-white"
                >
                  <option value="product_cutout">
                    Product Photo (Auto-Cutout)
                  </option>
                  <option value="logo">Brand Logo (SVG / PNG)</option>
                  <option value="font">Brand Font (.TTF / .OTF)</option>
                  <option value="background">Brand Backdrop</option>
                </select>
                <input
                  value={uploadLabel}
                  onChange={(e) => setUploadLabel(e.target.value)}
                  placeholder="Asset label (optional)"
                  className="rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-white"
                />
                <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg bg-zinc-800 px-3 py-2 text-sm font-medium text-white hover:bg-zinc-700">
                  <Upload className="h-4 w-4 text-indigo-400" />
                  {uploading ? "Processing..." : "Choose File"}
                  <input
                    type="file"
                    className="hidden"
                    disabled={uploading}
                    onChange={handleUploadAsset}
                  />
                </label>
              </div>
            </div>

            {/* Asset Grid */}
            <div>
              <div className="mb-2 text-xs font-medium uppercase tracking-wider text-zinc-400">
                Indexed Brand Assets ({activeBrand.assets.length})
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
                {activeBrand.assets.map((asset) => {
                  const previewRel = asset.cutoutRelativePath || asset.relativePath;
                  const isFont = asset.kind === "font";
                  return (
                    <div
                      key={asset.assetId}
                      className="overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950"
                    >
                      <div className="checkerboard flex h-28 items-center justify-center p-2">
                        {isFont ? (
                          <div className="text-center text-xs text-zinc-300">
                            <div className="text-xl font-bold">Aa</div>
                            <div className="truncate max-w-[120px]">
                              {asset.originalFilename}
                            </div>
                          </div>
                        ) : (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={`/api/files/brands/${activeBrand.brandId}/${previewRel}`}
                            alt={asset.label}
                            className="max-h-24 max-w-full object-contain"
                          />
                        )}
                      </div>
                      <div className="p-2">
                        <div className="truncate text-xs font-medium text-white">
                          {asset.label}
                        </div>
                        <div className="text-[11px] text-zinc-400">
                          {asset.kind === "product_cutout"
                            ? "Transparent Cutout"
                            : asset.kind}
                        </div>
                      </div>
                    </div>
                  );
                })}
                {activeBrand.assets.length === 0 && (
                  <div className="col-span-full rounded-xl border border-dashed border-zinc-800 p-6 text-center text-xs text-zinc-500">
                    Upload at least 1 logo and 1 product photo so drafts include your graphics.
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
