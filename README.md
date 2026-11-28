# CutScope

A local studio workbench for analyzing game trailer editing structure, pacing rhythm, audio energy, and visual composition — powered by lightweight Node.js + ONNX TransNetV2 inference and FFmpeg.

## Features

- **Lightweight Single-Stack TransNetV2 Inference**: Runs `transnetv2.onnx` (~30 MB) directly in Node.js via `onnxruntime-node` + local `ffmpeg` — no Python, PyTorch, or TensorFlow runtime required.
- **Zero-Re-Inference Live Editing**: Stores full per-frame cut probabilities in SQLite (`node:sqlite`). Adjust detection threshold, minimum shot duration, or manually add/remove cut points and watch ASL, CPM, histograms, and pacing curves recompute instantaneously.
- **Synced Pacing & Audio Rhythm**: Computes Average Shot Length (ASL), median/min/max/std-dev shot lengths, Cuts Per Minute (CPM), and a 5-bucket duration histogram alongside a zoomable multi-track timeline combining:
  - **Color & Luminance Barcode** (extracted in the same pass as TransNetV2 decoding)
  - **Cut Frequency / Rolling ASL Curve** (5s / 10s / 15s sliding window) + **Audio RMS Waveform** + **TransNetV2 Cut Spikes** & draggable threshold line
  - **Proportional Shot Filmstrip** with WebP frame tiling and interactive cut-seam editing
- **Scrub-Free Visual Previews**: Dense uniform WebP sprite sheet (`<= 420` frames, `0.25s` floor, center-of-bin `round=near` sampling) enables:
  - **Scrub Card** storyboard mode (move cursor across any shot card to scrub 7 frames)
  - **Tri-Frame Strip** mode (`IN | MID | OUT` contact strip per shot)
  - **Zero-Lag Hover Preview** anywhere on the timeline or pacing curve
- **Dual Local Import & Persistence**: Upload video files or link local file paths zero-copy (streamed with HTTP `206 Partial Content` Range requests). All analyses, notes, thresholds, and manual edits persist in `./data/cutscope.db`.

## Prerequisites

- **Node.js 24+** (uses built-in `node:sqlite`)
- **pnpm 9+**
- **FFmpeg & FFprobe** available on `PATH` (with `libwebp` support)

## Quickstart

```bash
# 1. Install dependencies
pnpm install

# 2. Download & verify TransNetV2 ONNX model (~30 MB -> ./data/models/transnetv2.onnx)
#    Supports HF_ENDPOINT override and automatic fallback to hf-mirror.com
pnpm setup:model

# 3. Start development servers (Hono API on :3179 + Vite client on :5173)
pnpm dev
```

Open `http://localhost:5173` in your browser, click **+ Analyze Trailer**, and import a video file or paste a local file path.

### Production Build & Run

```bash
pnpm build && pnpm start
```

Serves both API and built UI from `http://127.0.0.1:3179` (configurable via `PORT` and `HOST`).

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
| `1` / `2` / `3` | Switch layout (`Workbench` / `Storyboard` / `Monitor`) |
| `Ctrl + Wheel` | Zoom timeline (`1x` – `8x`) |

## Project Structure

- `shared/` — Shared TypeScript types and deterministic cut/metric/pacing engine (`types.ts`, `analytics.ts`)
- `server/` — Hono REST/SSE/Range server, `node:sqlite` DB, FFmpeg/FFprobe pipeline, and TransNetV2 ONNX inference
- `client/` — React 19 + Vite + Tailwind v4 + Radix UI studio workbench
- `scripts/` — CLI utilities (`setup-model.ts`)
