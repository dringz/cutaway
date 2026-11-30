<p align="center">
  <a href="https://dring.dev/cutaway/">
    <img src="./client/src/assets/brand/cutaway-app-icon.png" width="84" height="84" alt="Cutaway app icon" />
  </a>
</p>

<h1 align="center">Cutaway</h1>

<p align="center">
  Study how great trailers are cut — locally on your desktop.
</p>

<p align="center">
  <a href="https://dring.dev/cutaway/"><strong>Website</strong></a> ·
  <a href="#download"><strong>Download</strong></a> ·
  <a href="https://dring.dev/cutaway/web/">Web Preview</a> ·
  <a href="#what-you-can-do">What you can do</a> ·
  <a href="#keyboard-shortcuts">Shortcuts</a> ·
  <a href="#build-from-source">Build from Source</a> ·
  <a href="./README.zh-CN.md">简体中文</a>
</p>

<p align="center">
  <img src="./.github/readme/hero.webp" width="100%" alt="Cutaway workbench showing Blender Open Movie Charge with structure, shots, pacing, audio, and color timeline lanes" />
  <br />
  <sub>Analyzing <a href="https://studio.blender.org/films/charge"><em>Charge</em></a> (Blender Open Movie, CC BY 4.0) in Cutaway.</sub>
</p>

Drop in a movie trailer, game teaser, or short film, and Cutaway maps every cut, pacing shift, audio swell, and color mood onto one interactive timeline. Everything stays offline on your computer — no uploads, no accounts, and no setup required.

## What you can do

- **See the entire edit at a glance.** Import any video and watch its shots, pacing curve, soundtrack energy, and color flow unfold together, so you can immediately feel where a trailer builds tension and where it hits its climax.
- **Break down structure and take notes as you watch.** Mark acts and story beats along the timeline, add or remove cuts on any frame, and jot down shot notes — all updating instantaneously with full Undo/Redo.
- **Review frame by frame without losing your rhythm.** Scrub smoothly across shots, loop a single cut to study a transition, or switch between **Workbench**, **Storyboard**, and **Monitor** views without interrupting playback.
- **Keep your reference library organized.** Group trailers by campaign, genre, or client, search across your library, and store projects across multiple local folders.
- **Work comfortably, export cleanly.** Switch between 8 light and dark themes, English and Chinese interfaces, and export your shot list to CSV or JSON whenever you need to share notes or build a reference sheet.

## Download

Ready-to-run desktop apps are available on the [Cutaway Website](https://dring.dev/cutaway/) and [GitHub Releases](https://github.com/dringz/cutaway/releases) — download, open, and start analyzing offline right away.

| Platform | Package | Status |
| --- | --- | --- |
| **Windows (x64)** | Installer (`.exe`) & Portable (`.exe`) | Available |
| **macOS (Apple Silicon)** | `.dmg` & `.zip` | Available |
| **Linux (x64)** | `.AppImage` & `.deb` | Build from source |

Want a quick look before downloading? Try the [Web Preview](https://dring.dev/cutaway/web/) in desktop Chrome or Edge — it still runs locally in your browser with no uploads, though the desktop app is faster and supports more formats.

> [!NOTE]
> **First-launch security warning**
> Cutaway is a free, open-source project and is not yet signed with a paid commercial certificate. Every line of code is public and reproducible from this repository.
> - **Windows**: If SmartScreen says *"Windows protected your PC"*, click **More info → Run anyway**.
> - **macOS**: If Gatekeeper blocks first launch, run `xattr -cr /Applications/Cutaway.app` or allow it in **System Settings → Privacy & Security**.

## Keyboard Shortcuts

| Key | Action |
| --- | --- |
| `Space` | Play / Pause |
| `[` / `]` | Jump to previous / next cut |
| `←` / `→` | Step `-1` / `+1` frame |
| `C` | Add or remove a manual cut at the current frame |
| `L` | Loop the current shot |
| `Ctrl/⌘ + Z` / `Ctrl/⌘ + Shift + Z` | Undo / Redo |
| `1` / `2` / `3` | Switch between Workbench / Storyboard / Monitor |
| `Ctrl/⌘ + B` / `Ctrl/⌘ + Alt + B` | Show or hide Library / Inspector |
| `Ctrl/⌘ + O` / `Ctrl/⌘ + Shift + O` | Import video(s) / Open from local path |
| `Ctrl/⌘ + K` | Open Command Palette |
| `=` / `-` / `0` or `Ctrl + Wheel` | Zoom timeline in / out / fit |
| `F2` | Rename current analysis |
| `?` | View all shortcuts |

## Build from Source

Want to hack on Cutaway, run it as a local web app, or package it yourself?

### Prerequisites

- **Node.js 24+** and **pnpm 9+**
- **FFmpeg & FFprobe (LGPL)** — fetched automatically by `pnpm setup`

### Run locally

```bash
# 1. Install dependencies
pnpm install

# 2. Fetch LGPL FFmpeg and the cut-detection model (SHA-256 verified)
pnpm setup

# 3. Start the web dev server (http://localhost:5173)
pnpm dev

# Or launch the Electron desktop app in dev mode
pnpm dev:electron
```

### Production build, packaging & tests

```bash
# Build and run the standalone local web server (http://127.0.0.1:3179)
pnpm build && pnpm start

# Package desktop builds
pnpm dist:win
pnpm dist:mac
pnpm dist:linux

# Typecheck and test suite
pnpm run typecheck
pnpm test
```

<details>
<summary><strong>Advanced configuration &amp; project structure</strong></summary>

#### Static browser build

Cutaway can also be built as a standalone static web app (live preview at [dring.dev/cutaway/web](https://dring.dev/cutaway/web/)) that runs entirely in the browser (desktop Chrome or Edge, H.264 MP4 with optional AAC audio):

```bash
# Develop or build static bundle into web-dist/
pnpm dev:web-static
pnpm build:web-static

# Preview locally, verify output, or run browser E2E tests
pnpm exec vite preview --mode web-static
node scripts/web-static.mjs check
pnpm test:web-static chrome   # or msedge (requires FFmpeg with libx264)
```

- **Local-only processing & storage** — The cut-detection model and WASM engine load on demand on first analysis and cache for offline use. Analyses are stored in IndexedDB and thumbnails in OPFS; source videos are referenced by default, with an option to keep an offline copy.
- **Hosting `web-dist/`** — Mount the directory as a unit at the site root or a subdirectory over HTTPS (including `licenses/`). Serve JS and WASM with standard MIME types (`application/wasm` for `.wasm`), serve the packed model file without HTTP `gzip` content-encoding, revalidate `index.html`, `sw.js`, and `engine/manifest.json`, and cache hashed assets immutably.

#### Environment overrides
- `HF_ENDPOINT` — custom mirror for downloading `transnetv2.onnx` (falls back automatically to `hf-mirror.com`)
- `TRANSNETV2_MODEL_PATH` — path to a local `transnetv2.onnx` file
- `FFMPEG_PATH` / `FFPROBE_PATH` — custom FFmpeg / FFprobe binaries
- `CUTAWAY_DATA_DIR`, `PORT`, `HOST`, `CUTAWAY_JOB_CONCURRENCY` — runtime data directory, server binding, and worker concurrency

#### Architecture
- `shared/` — Shared TypeScript types and deterministic shot/pacing analytics (`types.ts`, `analytics.ts`)
- `server/` — Hono local server, `node:sqlite` storage, FFmpeg/FFprobe pipeline, and `onnxruntime-node` TransNetV2 inference
- `client/` — React 19 + Vite + Tailwind v4 + Radix UI workbench
- `electron/` — Electron desktop shell, preload bridge, native menus, and embedded server lifecycle
- `scripts/` — Setup and packaging utilities (`setup-ffmpeg.ts`, `setup-model.ts`, `generate-icons.mjs`, `generate-mac-assets.swift`, `electron-after-pack.mjs`)

</details>

## License, Trademarks & Third-Party Notices

Cutaway's source code is released under the [MIT License](./LICENSE).

The **Cutaway** name, logo, wordmark, app icons, and related brand assets are **excluded from the MIT License** and remain **All Rights Reserved** (`Copyright © 2026 Dring`). If you fork, modify, or redistribute the software, you must replace the Cutaway name and brand icons with your own. See [`TRADEMARKS.md`](./TRADEMARKS.md) for details.

Packaged desktop distributions bundle unmodified third-party binaries and model weights for offline use under their respective licenses (full texts in [`THIRD-PARTY-NOTICES.txt`](./THIRD-PARTY-NOTICES.txt) and [`LICENSES/`](./LICENSES/)):

- **FFmpeg & FFprobe** — [LGPL-3.0-or-later](./LICENSES/FFmpeg-LGPL-3.0.txt) (dynamically linked, strictly built without `--enable-gpl` or `--enable-nonfree`, invoked as standalone child processes). Corresponding FFmpeg source tarballs and build configs are published on the [Releases page](https://github.com/dringz/cutaway/releases), [ffmpeg.org](https://ffmpeg.org/releases/), and [BtbN/FFmpeg-Builds](https://github.com/BtbN/FFmpeg-Builds) (macOS LGPL CI workflow in [`.github/workflows/build-ffmpeg-lgpl-macos.yml`](./.github/workflows/build-ffmpeg-lgpl-macos.yml)). Users may replace bundled binaries in `resources/bin/` or override `FFMPEG_PATH` / `FFPROBE_PATH`.
- **ONNX Runtime (`onnxruntime-node`)** — [MIT License](./LICENSES/ONNX-Runtime-MIT.txt) (`Copyright (c) Microsoft Corporation`, CPU execution provider only; proprietary `DirectML.dll` and `dxcompiler.dll` are pruned during packaging). See [`LICENSES/ONNX-Runtime-ThirdPartyNotices.txt`](./LICENSES/ONNX-Runtime-ThirdPartyNotices.txt).
- **TransNetV2 (`transnetv2.onnx`)** — [MIT License](./LICENSES/TransNetV2-MIT.txt) (`Copyright (c) 2020 Tomáš Souček`, [`soCzech/TransNetV2`](https://github.com/soCzech/TransNetV2); ONNX export from [`elya5/transnetv2`](https://huggingface.co/elya5/transnetv2)).
