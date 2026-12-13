# Ad Studio — Local Creative Draft & Export Engine

Local-first Next.js + Node.js studio for ingesting brand kits, deconstructing reference advertisements, and generating portable, layered creative drafts (`.psd`, `.svg`, and raw asset bundles).

## Features (Phase 1)
- **Brand Kits:** Upload logos, product shots (automatic alpha cutout extraction), brand colors, typography, and copy guidelines.
- **Ad References:** Upload reference ad images or import from direct image URLs.
- **API / Local Mode Switch:**
  - **API (Default):** Gemini Vision + optional Imagen background scene generation.
  - **Local:** Ollama Vision endpoint with automatic deterministic studio fallback for offline use.
- **Portable Exports:** Downloads self-contained `.zip` bundles with `preview.png`, multi-layer `editable.psd` (`ag-psd`), layered vector `editable.svg`, `blueprint.json`, `copy.md`, `fonts/`, and separated `assets/`, plus Windows File Explorer integration.

## Getting Started

```powershell
npm install
npm run dev
```

Open `http://localhost:3000` and configure your Gemini API key or local Ollama settings in **Settings**.

## Scripts
- `npm run dev` — Start local web app on port 3000
- `npm run build` — Production build
- `npm run typecheck` — Run `tsc --noEmit`
- `npm run test:pipeline` — Run end-to-end cutout, blueprint, PSD/SVG, and ZIP verification
