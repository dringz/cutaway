# Changelog

All notable changes to Cutaway will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.3.0] - 2026-11-29

First public desktop & web release of **Cutaway**.

### Highlights

- **Local Offline Cut Analysis**: Detect frame-accurate cuts locally using TransNetV2 ONNX (`onnxruntime-node`) and LGPL FFmpeg — no Python runtime or cloud uploads required.
- **Multi-Lane Interactive Timeline**: Dedicated resizable lanes for `Structure`, `Shots`, `Pacing` (CPM / ASL), `Audio`, `Detection`, and `Color Barcode`, with focus presets (`Overview`, `Pacing`, `Detection Review`, `All`) and an isolated smooth playhead layer.
- **Live Editing & Full Undo/Redo**: Adjust detection threshold, minimum shot duration, manual cuts, shot notes, and narrative structure segments in real time without re-running inference, backed by SQLite (`node:sqlite`) and gesture-merged Undo/Redo.
- **Three Studio Layouts**: Switch seamlessly between `Workbench`, `Storyboard` (with draggable floating mini-player), and `Monitor` modes without dropping playback or timecode.
- **Library, Groups & Multi-Directory Storage**: Organize projects with color-coded groups, marquee selection, search, pacing sparklines, undoable soft-delete, and configurable local storage directories.
- **Desktop Experience**: Electron desktop shell with immersive titlebars, native menus and dialogs, unified Command Palette (`Ctrl/⌘+K`), NLE shortcuts, onboarding flow, 8 light/dark studio themes (tinted & pure neutral gray), bilingual UI (English & 简体中文), and CSV/JSON shot-list export.
- **Licensing & Packaging Compliance**: Bundled strictly-LGPL FFmpeg/FFprobe (`--disable-gpl`, `--disable-nonfree`, `libwebp` enabled), CPU-only ONNX Runtime (proprietary DirectML binaries pruned), and bundled `LICENSES/` + `THIRD-PARTY-NOTICES.txt`.
