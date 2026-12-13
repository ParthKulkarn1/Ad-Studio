# System Architecture: Local Ad Studio & Portable Draft Generator

> [!NOTE]
> **Design Goal:** A local-first web application (`localhost:3000`) that ingests a company's full brand kit, discovers or accepts high-performing reference ads (static, carousel, video), deconstructs them into a unified blueprint, synthesizes brand-accurate drafts, and packages **fully portable, layered export bundles** ready for Photoshop, Figma, Illustrator, Premiere Pro, or DaVinci Resolve.

---

## 1. Runtime Topology (Local-First Architecture)

Running locally eliminates cloud upload/download bottlenecks for heavy video stems and PSDs, keeps proprietary brand assets on your machine, and costs \$0 to host. Every storage and queue layer sits behind clean Python interfaces so the exact codebase can be deployed to the cloud later if needed.

```mermaid
flowchart TB
    User["Browser UI (Next.js @ localhost:3000)"]
    API["FastAPI Server (@ localhost:8000)"]
    SSE["SSE Stream (/api/jobs/{id}/events)"]
    Queue["Local Job Queue (SQLite-backed Worker / Huey)"]
    
    subgraph LocalStorage ["Local Workspace (./data/)"]
        DB["SQLite + Vector Index (sqlite-vec / FAISS)"]
        FS["Filesystem Store (brands / references / drafts)"]
    end

    subgraph Workers ["Processing & Synthesis Engines"]
        Scraper["Ad Sourcing Connectors (Playwright / APIs)"]
        Decon["Deconstructor (VLM + PySceneDetect + faster-whisper)"]
        Synth["Synthesizer (LLM Copy + Image/Video Gen + BiRefNet)"]
        NodeSidecar["Node Media Worker (ag-psd + Remotion)"]
        Packager["Export Packager (SVG + PSD + FCPXML + OTIO + ZIP)"]
    end

    User <-->|"REST + Media Previews"| API
    API -->|"Live Progress"| SSE --> User
    API <--> DB
    API <--> FS
    API -->|"Enqueue Async Jobs"| Queue
    Queue --> Scraper
    Queue --> Decon
    Queue --> Synth
    Synth --> NodeSidecar
    NodeSidecar --> Packager
    Packager -->|"Write Export Bundle"| FS
```

### Why This Stack Fits a Local Windows/Desktop Setup
* **Zero-Docker Default:** Uses **SQLite** + local filesystem (`./data/`) + a Python background worker process out of the box—no mandatory Redis/Postgres/S3 containers just to run locally.
* **Hybrid Python + Node Media Sidecar:**
  * **Python (FastAPI)** handles AI orchestration, `faster-whisper`, `PySceneDetect`, `FFmpeg`, `OpenTimelineIO`, and `rembg`/`BiRefNet`.
  * **Node.js CLI/Sidecar** handles **`ag-psd`** (industry-standard layered `.psd` generation) and **`Remotion`** (React-based deterministic motion graphics & kinetic captions).

---

## 2. Core Data Flow & Unified Blueprint IR

All media types—static images, multi-slide carousels, and videos—compile into a single Intermediate Representation (`CreativeBlueprint`). A static ad is simply a 1-scene blueprint with `duration_ms: 0`.

```mermaid
flowchart LR
    Ref["Reference Ad (PNG / Carousel / MP4)"] --> Type{"Format?"}
    Type -->|"Static / Carousel"| VLM1["VLM + OCR Zone Parser"]
    Type -->|"Video"| VideoProc["PySceneDetect + faster-whisper + VLM"]
    VLM1 --> BP["Unified CreativeBlueprint JSON"]
    VideoProc --> BP
    Brand["BrandProfile + Cutouts + Fonts"] --> Adapt["Copy & Palette Adapter"]
    BP --> Adapt
    Adapt --> Gen["Scene / BG / Audio Generator"]
    Gen --> Compose["Layered Assembler (SVG / ag-psd / Remotion / OTIO)"]
    Compose --> Zip["Portable Bundle (.zip + Local Folder)"]
```

### Key Schemas

#### A. `BrandProfile` (`data/brands/<brand_id>/profile.json`)
```json
{
  "brand_id": "acme_skincare",
  "name": "Acme Botanicals",
  "voice": "Clinical yet warm, concise, evidence-driven. No exclamation spam.",
  "value_props": [
    "Dermatologist-tested peptide serum",
    "Visible barrier repair in 14 days",
    "Fragrance-free & vegan"
  ],
  "palette": {
    "primary": "#1B3B36",
    "secondary": "#F4EFEA",
    "accent": "#D97757",
    "text_dark": "#111827",
    "text_light": "#FFFFFF"
  },
  "fonts": {
    "display": { "family": "Playfair Display", "file": "fonts/PlayfairDisplay-Bold.ttf" },
    "body": { "family": "Inter", "file": "fonts/Inter-Regular.ttf" }
  },
  "assets": [
    {
      "asset_id": "prod_serum_front",
      "kind": "product_cutout",
      "raw_path": "raw/serum_front.png",
      "cutout_path": "cutouts/serum_front_alpha.png",
      "aspect_ratio": 0.65,
      "angle_tags": ["front", "studio", "upright"],
      "embedding_id": 104
    },
    {
      "asset_id": "logo_light",
      "kind": "logo",
      "variant": "light_bg",
      "svg_path": "logos/acme_dark.svg",
      "png_path": "logos/acme_dark.png"
    }
  ]
}
```

#### B. `CreativeBlueprint` (`data/drafts/<draft_id>/blueprint.json`)
```json
{
  "blueprint_id": "bp_9021",
  "format": "video",
  "aspect_ratio": "9:16",
  "resolution": { "width": 1080, "height": 1920 },
  "archetype": "3_reasons_why_product_demo",
  "audio_tracks": {
    "voiceover": {
      "script": "Three reasons your skin barrier still feels tight...",
      "pacing_wpm": 155,
      "audio_path": "stems/voiceover.wav"
    },
    "music": { "mood": "upbeat_minimal_electronic", "audio_path": "stems/music.wav" }
  },
  "scenes": [
    {
      "scene_id": "scene_01",
      "start_ms": 0,
      "end_ms": 2800,
      "background": {
        "mode": "generated_video",
        "prompt": "Warm sunlit minimalist bathroom counter, soft morning shadows, shallow DOF",
        "asset_path": "stems/scene_01_bg.mp4"
      },
      "layers": [
        {
          "id": "hook_headline",
          "type": "text",
          "z_index": 20,
          "bbox": [0.08, 0.12, 0.84, 0.16],
          "role": "hook",
          "max_chars": 48,
          "adapted_text": "3 Reasons Your Skin Barrier Feels Tight",
          "style": { "font_role": "display", "color_role": "text_light", "align": "center" }
        },
        {
          "id": "hero_product",
          "type": "product_image",
          "z_index": 10,
          "bbox": [0.25, 0.35, 0.50, 0.45],
          "selected_asset_id": "prod_serum_front",
          "motion": "subtle_zoom_in"
        }
      ]
    }
  ]
}
```

---

## 3. Detailed Module Specifications

### Module 1: Brand Kit Ingestion & Indexing
1. **Upload & Validation:** Accepts logos (`.svg`, `.png`), product images (`.png`, `.jpg`, `.webp`), font files (`.ttf`, `.otf`, `.woff2`), brand guidelines (`.pdf`/`.md`/form), and color hex codes.
2. **Automated Cutout Pipeline:** Runs **BiRefNet** (or `rembg` locally) on all raw product photos, trims transparent padding, checks edge cleanliness, and saves 32-bit RGBA PNGs.
3. **Visual Embedding Index:** Computes CLIP/SigLIP vectors for every product shot so the synthesizer automatically selects the product photo whose camera angle/orientation best matches a reference ad's `hero_product` bounding box.

### Module 2: Pluggable Ad Sourcing Engine
Implements a unified `AdSourceConnector` base class so you can run **Automated only**, **Manual only**, or **Mixed**:

| Sourcing Mode | Implementation Details | Output Normalized To |
| :--- | :--- | :--- |
| **Meta Ad Library Connector** | Playwright / API fetcher filtering by country, media type (`IMAGE`/`VIDEO`), active status, and keyword/advertiser page. Captures **start date** to compute `days_active`. | `ReferenceAd` |
| **TikTok Creative Center / Google Ads Transparency** | Connector plugins fetching top-performing regional creatives & thumbnails/MP4s. | `ReferenceAd` |
| **Manual / Direct Ingest** | Upload local images/MP4s, drag-and-drop folders, or paste a direct ad/landing-page URL. | `ReferenceAd` |

* **Deduplication:** Computes perceptual hash (`pHash`) on images/first frames + embedding cosine similarity (`>0.95`) so identical ad variations aren't surfaced repeatedly.
* **Creative Quality Scorer:** Combines **Longevity Score** (e.g., running >30 days) with a **VLM Reproducibility Score** (`1–10` on layout clarity, text readability, and feasibility of swapping brand assets cleanly without live-actor reshoots).

### Module 3: Format-Agnostic Deconstructor
* **Static & Carousel Path:**
  * Sends the ad image (or ordered carousel slides) to a Multimodal VLM with structured JSON output + OCR verification.
  * Extracts exact normalized bounding boxes (`[x, y, w, h]`), `z_index`, background classification (`solid_graphic`, `gradient`, `studio_photo`, `lifestyle_scene`), color roles, and rhetorical copy slots (`eyebrow`, `headline`, `proof_badge`, `us_vs_them_row`, `cta`).
* **Video Path:**
  1. **Shot Detection:** `PySceneDetect` splits the MP4 into discrete visual shots with millisecond timestamps.
  2. **Audio & Caption Extraction:** `faster-whisper` generates word-level timestamps (`word`, `start_ms`, `end_ms`) and separates speech vs. background music cadence.
  3. **Multimodal Timeline Mapping:** Passes sampled keyframes per shot + transcript to the VLM to label each shot's structural purpose (*Hook*, *Problem*, *Product Reveal*, *Social Proof*, *CTA End-Card*) and overlay coordinates.

### Module 4: Adaptation & Synthesis Engine
1. **Copy Adapter (LLM):** Rewrites every `copy_slot` using the brand's `value_props` and `voice`, strictly enforcing `max_chars` (with automatic retry/shortening if over budget).
2. **WCAG Contrast Solver:** Maps reference color roles (`bg`, `accent`, `text`) to `BrandProfile.palette`. Automatically checks contrast ratios ($\ge 4.5:1$ for body, $\ge 3.0:1$ for large headlines) and picks `text_dark` vs `text_light` accordingly.
3. **Visual & Video Synthesis (Hybrid Approach):**
   * **Rule #1:** *Never* let an image/video diffusion model render your brand's logo or typography.
   * **Static Backgrounds:** Graphic layouts are drawn deterministically in SVG/Canvas; lifestyle/studio backgrounds mask out the original product & text and generate a clean matching environment plate via an image generation API (or local Flux/SDXL).
   * **Product Compositing:** Places your brand's transparent product cutout into the target bounding box with programmatic soft drop-shadow/grounding (and optional relighting pass).
   * **Video Assembly:** Renders kinetic typography, product animations, and badges in **Remotion**, composites generated/clean B-roll clips, synthesizes TTS voiceover paced to each scene's duration, and generates `.srt` captions.

### Module 5: Portable Export Packager
Packages every completed draft into `data/drafts/<draft_id>/bundle/` + a single downloadable `.zip`:

#### Static / Carousel Bundle
* `preview.png` (or `slide_01_preview.png`...) — Flattened high-res preview.
* `editable.psd` — Multi-layer Photoshop file generated by the Node **`ag-psd`** worker (separate layers for Background, Shadow, Product Cutout, Accent Shapes, Text overlays, Logo).
* `editable.svg` — Pure vector SVG with real `<text>` elements, font-family references, and linked/embedded layers (imports cleanly into **Figma**, **Illustrator**, **Affinity**).
* `fonts/` — Copies of the `.ttf`/`.otf` brand font files used.
* `assets/` — Clean `01_background.png`, `02_product_cutout.png`, `03_logo.svg`, and `copy.md`.

#### Video Bundle
* `preview.mp4` — Full composite render for immediate review.
* `timeline.fcpxml` — Final Cut Pro XML (imports directly into **DaVinci Resolve**, **Premiere Pro**, and **Final Cut Pro** with tracks already arranged).
* `timeline.otio` — **OpenTimelineIO** interchange file for universal NLE pipelines.
* `captions.srt` — Word/phrase-timed subtitle file.
* `script.md` — Adapted hook, scene timestamps, and voiceover script.
* `stems/` — Uncompressed/clean `scene_XX_bg.mp4` clips, `overlays/*.png` transparent graphics, `voiceover.wav`, and `music.wav`.

---

## 4. API & Real-Time Job Contract

### REST Endpoints (`FastAPI @ localhost:8000`)
* **Brand Kits:** `POST /api/brands`, `GET /api/brands`, `POST /api/brands/{id}/assets` (triggers cutout + embedding job).
* **Sourcing:**
  * `POST /api/sources/crawl` — Trigger Meta/TikTok/Google search by keyword/page.
  * `POST /api/sources/upload` — Upload manual reference images/videos or paste URLs.
  * `GET /api/references` — Filterable Inspiration Pool (by source, format, score, niche).
* **Draft Generation & Quick Swaps:**
  * `POST /api/drafts/generate` — Body: `{ brand_id, reference_ids[], format_override? }`. Returns `job_id`.
  * `POST /api/drafts/{id}/regenerate-part` — Swap product cutout, regenerate BG plate only, or rewrite copy slot without re-running the whole pipeline.
* **Exports & Local OS Integration:**
  * `GET /api/drafts/{id}/download` — Streams the complete `.zip` bundle.
  * `POST /api/drafts/{id}/reveal` — Opens `data/drafts/<draft_id>/bundle/` directly in Windows File Explorer (`explorer.exe`).

### Real-Time Progress (SSE)
`GET /api/jobs/{job_id}/events` streams live stage updates to the UI:
```json
{ "stage": "deconstructing", "progress": 35, "message": "Detected 4 video shots and extracted 12 caption segments" }
```

---

## 5. Local Web App UI (`Next.js @ localhost:3000`)

Four focused views—no bloated built-in canvas editor:
1. **Brand Kits:** Upload logos, fonts, colors, product shots; inspect auto-generated transparent cutouts.
2. **Inspiration Pool:** Unified feed combining auto-crawled winning ads + your manually uploaded references, filterable by format (`Static` / `Carousel` / `Video`), source, and score. Select 1 or batch-select multiple references to clone.
3. **Draft Studio:** Side-by-side comparison (**Original Reference** vs. **Brand Draft Preview**), live generation progress bar, preflight warnings (contrast / text length), and 1-click part swaps (*Swap Product*, *Regenerate BG*, *Tweak Copy*).
4. **Exports Library:** History of all generated drafts with **Download ZIP** and **Open Local Folder** actions.

---

## 6. Repository Structure & Phased Build Plan

```text
ad-studio/
├── apps/
│   ├── web/                    # Next.js 15 + Tailwind (localhost:3000)
│   ├── api/                    # FastAPI + SQLite + Huey local worker (localhost:8000)
│   │   ├── connectors/         # Meta Ad Library, TikTok, Manual Upload
│   │   ├── deconstructor/      # VLM layout parser, PySceneDetect, faster-whisper
│   │   ├── synthesizer/        # LLM copywriter, contrast solver, image/video gen
│   │   ├── packager/           # SVG, FCPXML, OTIO, ZIP builder
│   │   └── models/             # BrandProfile, ReferenceAd, CreativeBlueprint
│   └── media-worker/           # Node.js sidecar for ag-psd (.psd) & Remotion (.mp4)
├── data/                       # Gitignored local runtime store
│   ├── studio.db               # SQLite metadata + embeddings
│   ├── brands/
│   ├── references/
│   └── drafts/
└── scripts/
    └── dev.ps1                 # Single command to launch Web + API + Worker locally
```

### Recommended Implementation Phases
1. **Phase 1 — Core Foundation & Static Pipeline:**
   * Set up repo (`web`, `api`, `media-worker`), SQLite schema, and `BrandProfile` + cutout pipeline.
   * Build manual/URL ad ingest + VLM `CreativeBlueprint` extraction for static images.
   * Implement static synthesis + portable bundle exporter (`preview.png`, `editable.svg`, `editable.psd` via `ag-psd`, `assets/`, `fonts/`, `.zip`, and Windows Explorer reveal).
2. **Phase 2 — Pluggable Ad Crawlers & Carousels:**
   * Add automated Meta Ad Library / TikTok / Google connectors + pHash deduplication + VLM scoring.
   * Extend `CreativeBlueprint` and packager to multi-slide carousels.
3. **Phase 3 — Video Deconstruction & NLE Timeline Export:**
   * Integrate `PySceneDetect` + `faster-whisper` + VLM video shot mapping.
   * Build `Remotion` motion templates + TTS/B-roll generation + `OpenTimelineIO` (`.otio` / `.fcpxml`) & separated `stems/` export.
