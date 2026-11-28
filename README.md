# Cutaway

A local desktop & web studio workbench for analyzing trailer editing structure, pacing rhythm, audio energy, and visual composition — powered by lightweight Node.js + ONNX TransNetV2 inference, FFmpeg, and Electron.

## Features

- **Lightweight Single-Stack TransNetV2 Inference**: Runs `transnetv2.onnx` (~30 MB) directly in Node.js via `onnxruntime-node` + `ffmpeg` — no Python, PyTorch, or TensorFlow runtime required.
- **Zero-Re-Inference Live Editing & Full Undo/Redo**: Stores full per-frame cut probabilities in SQLite (`node:sqlite`). Adjust detection threshold, minimum shot duration, notes, or manual cuts with gesture-merged Undo/Redo (`Ctrl/⌘+Z`, `Ctrl/⌘+Shift+Z`) — including undoable soft-delete for Library analyses.
- **Multi-Lane Canvas Timeline**: Dedicated, resizable lanes (`Ruler`, `Shots`, `Pacing`, `Audio`, `Detection`, `Color Barcode`) with Focus Presets (`Overview`, `Pacing`, `Detection Review`, `All`, `Custom`), LOD shot labels, viewport virtualization, and an isolated amber playhead layer so playback stays silky smooth.
- **Zero-Flicker Studio Workbench**: Single permanent `<video>` layout tree preserves playback & timecode seamlessly across `Workbench` / `Storyboard` (with draggable floating mini-player) / `Monitor` modes, paired with LRU-cached Stale-While-Revalidate analysis switching.
- **Library, Groups & Desktop Shell**: Full-page Library view with groups, marquee selection, and pacing spark charts, plus an Electron desktop shell with immersive titlebars, native dialogs, 8 themes, and a dedicated Settings page.
- **Desktop-Class Menus & Command System**: Unified command registry powering the TopBar App Menubar, custom context menus on every workspace region, searchable Shortcuts Dialog (`?`), `Ctrl/⌘+K` Command Palette, and CSV/JSON shot-list export.
- **Background Job Queue & Live Previews**: Non-blocking multi-file import with worker-backed FIFO server queue (`CUTAWAY_JOB_CONCURRENCY`), instant cancellation & cleanup, global SSE streaming, and live-developing color barcode + real-time TransNetV2 confidence spikes while analyzing.
- **Bilingual UI & Density Control**: Built-in English & 简体中文 (`i18next` + `Intl` formatting), self-hosted Geist Sans / Geist Mono typography, and `Comfortable` / `Compact` density modes.

## Prerequisites

- **Node.js 24+** (uses built-in `node:sqlite`)
- **pnpm 9+**
- **FFmpeg & FFprobe**: Bundled via `ffmpeg-static` / `ffprobe-static` (or override with `FFMPEG_PATH` / `FFPROBE_PATH` or system `PATH` with `libwebp` support)

## Quickstart

```bash
# 1. Install dependencies
pnpm install

# 2. Download & verify TransNetV2 ONNX model (~30 MB -> ./data/models/transnetv2.onnx)
#    Supports HF_ENDPOINT override and automatic fallback to hf-mirror.com
pnpm setup:model

# 3. Start web development servers (Hono API on :3179 + Vite client on :5173)
pnpm dev

# Or launch the Electron desktop app in dev mode
pnpm dev:electron
```

Open `http://localhost:5173` in your browser (or use the Electron window), click **+ Analyze Trailer**, and import a video file or paste a local file path.

### Production Build & Packaging

```bash
# Build & run local web server
pnpm build && pnpm start

# Package desktop installers (Windows / macOS / Linux)
pnpm dist:win
pnpm dist:mac
pnpm dist:linux
```

`pnpm start` serves both API and built UI from `http://127.0.0.1:3179` (configurable via `PORT`, `HOST`, and `CUTAWAY_DATA_DIR`).

### Typecheck & Tests

```bash
pnpm run typecheck
pnpm test
```

The test suite includes unit tests for the shared analytics engine (`shared/analytics.test.ts`) and an end-to-end backend integration test (`server/services/pipeline.integration.test.ts`) that synthesizes a multi-cut MP4 with FFmpeg and verifies TransNetV2 ONNX cut accuracy, WebP sprite/cover generation, audio envelope extraction, SQLite persistence, SSE job streaming, and HTTP Range video streaming.

## Model Configuration

`transnetv2.onnx` is stored locally at `./data/models/transnetv2.onnx` (gitignored) and can be downloaded either ahead of time via `pnpm setup:model` or automatically on first analysis / via the UI status pill.

- Primary URL: `${HF_ENDPOINT || 'https://huggingface.co'}/elya5/transnetv2/resolve/main/transnetv2.onnx`
- Automatic fallback: `https://hf-mirror.com/elya5/transnetv2/resolve/main/transnetv2.onnx`
- Custom model path override: `TRANSNETV2_MODEL_PATH=/path/to/transnetv2.onnx`

## NLE Keyboard Shortcuts

| Key | Action |
| --- | --- |
| `Space` | Play / Pause |
| `[` / `]` | Jump to previous / next cut |
| `←` / `→` | Step `-1` / `+1` frame |
| `C` | Toggle manual cut at current frame |
| `L` | Toggle loop active shot |
| `Ctrl/⌘ + Z` / `Ctrl/⌘ + Shift + Z` | Undo / Redo (edits & analysis deletion) |
| `1` / `2` / `3` | Switch layout (`Workbench` / `Storyboard` / `Monitor`) |
| `Ctrl/⌘ + B` / `Ctrl/⌘ + Alt + B` | Toggle Library / Inspector sidebar |
| `Ctrl/⌘ + O` / `Ctrl/⌘ + Shift + O` | Import video(s) / Analyze local path |
| `Ctrl/⌘ + F` | Search Library |
| `Ctrl/⌘ + K` | Open Command Palette |
| `=` / `-` / `0` or `Ctrl + Wheel` | Zoom timeline in / out / fit |
| `F2` | Rename current analysis |
| `?` | Open Keyboard Shortcuts dialog |

## Project Structure

- `shared/` — Shared TypeScript types and deterministic cut/metric/pacing engine (`types.ts`, `analytics.ts`)
- `server/` — Hono REST/SSE/Range server, `node:sqlite` DB, worker-backed FFmpeg/FFprobe pipeline, and TransNetV2 ONNX inference
- `client/` — React 19 + Vite + Tailwind v4 + Radix UI studio workbench
- `electron/` — Electron desktop main process, preload bridge, native titlebar/dialogs, and packaged server lifecycle
- `scripts/` — CLI and build utilities (`setup-model.ts`, `generate-icons.mjs`, `electron-after-pack.mjs`)
