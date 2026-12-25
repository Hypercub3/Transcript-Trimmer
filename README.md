# Transcript Trimmer

Windows desktop application (Electron + React + TypeScript) that uses local **Silero VAD v5** neural voice detection and **OpenRouter Speech-to-Text** models to trim non-speech audio and edit recordings interactively by selecting transcript text on a unified, non-destructive timeline.

> **Latest Release:** Download the self-contained Windows x64 Installer, Single-File Portable `.exe`, or Zero-Extraction Portable `.zip` (with **FFmpeg** and **Silero VAD v5** bundled — no Node.js or system FFmpeg required) from [GitHub Releases](https://github.com/Hypercub3/Transcript-Trimmer/releases).

## Documentation

### Functional Documentation (Reference & Architecture)
- **[User Guide](docs/USER_GUIDE.md)** — Setup, Portable Mode, UI controls, OpenRouter transcription, interactive transcript editing, waveform navigation, `.ttrim` projects, audio/subtitle export, searchable keyboard shortcuts, and troubleshooting.
- **[Architecture & Developer Guide](docs/ARCHITECTURE.md)** — Process model, non-destructive timeline engine, Silero VAD v5 ONNX worker, Portable Mode & bundled FFmpeg pipeline, OpenRouter chunking/parsing, DPAPI storage & `.ttrim` schema, IPC contract, and build/packaging scripts.

### Educational Guides (`docs/learn/`)
- **[Personalization & Audio-Tuning Guide](docs/learn/PERSONALIZATION_AND_TUNING.md)** — How and why neural VAD, hysteresis (`Start` vs. `End`), the 4-stage timing pipeline (`Min Silence`, `Min Speech`, `Pre/Post Pad`, `Merge Gap`), crossfades, LUFS loudness normalization, audio formats, custom presets, and filler lists work — plus a *Symptom → Cause → Fix* cheat sheet.
- **[Transcription Models, Workflows & Privacy](docs/learn/TRANSCRIPTION_AND_WORKFLOWS.md)** — `[Words]` vs. `[Segment-only]` timestamps, choosing OpenRouter STT models, language hints, diarization, silence-boundary chunking, real-world workflow recipes, and local vs. cloud privacy & cost transparency.
- **[Glossary](docs/learn/GLOSSARY.md)** — Plain-English definitions of audio, VAD, transcription, and security terms (LUFS, hysteresis, ONNX, PCM, crossfade, diarization, DPAPI, SRT/VTT, etc.).

## Features

- **Local Silero VAD v5 (ONNX)**: Pre-computes speech probabilities on import in a background worker thread so every timing & sensitivity slider updates the timeline instantaneously without re-transcribing.
- **Full Granular VAD & Timing Controls**: Speech Start & End (hysteresis) thresholds, Min Silence Duration, Min Speech Duration, Pre/Post Speech Padding, Merge Gap, Splice Crossfade, optional Transcript Word-Gap trimming, and Built-in + Custom Presets.
- **OpenRouter Speech-to-Text**: Live STT model picker (`GET /api/v1/audio/transcriptions/models`), word-level timestamps (`verbose_json`), optional Language & Speaker Diarization, automatic VAD silence-boundary chunking for long files, and graceful segment-level timestamp fallback.
- **3 Switchable Transcript Views**:
  - **Inline / Markup** (`Ctrl+1`): Struck-through cuts + clickable inline silence chips (`1.8s cut`)
  - **Clean Edited** (`Ctrl+2`): Surviving audio text with a **Show cuts / Hide cuts (`D`)** strikethrough toggle
  - **Side-by-Side Diff** (`Ctrl+3`): Original full transcript synced alongside the trimmed result (with **Show cuts / Hide cuts**)
- **Transcript Editing & Keyboard Workflow**: Drag/Shift-select words to Cut (`Del`) or Keep (`R`), `Alt+Click` to restore cut words, Karaoke follow-along + auto-scroll, Search + Cut All Matches (`Ctrl+F`), customizable Filler Word highlighter & one-click removal (`F`), inline typo correction (double-click or `F2`), 60-step Undo/Redo (`Ctrl+Z` / `Ctrl+Y`), and an in-app **searchable Keyboard Shortcuts reference (`?` / `Ctrl+/`)** with `J`/`K`/`L` shuttle, `±5s`/`±15s`/`±0.5s` seeking, and `[` / `]` segment jumping.
- **Interactive Waveform Canvas**: Zoomable waveform (up to 80x, `+`/`-`/`0`) with shaded kept/cut regions, Silero VAD speech-probability curve overlay (`V`) + live threshold lines, draggable cut edges for millisecond fine-tuning, `Shift+Drag` range selection, minimap pan bar, and live Skip-Cuts playback (*Preview Edited* vs. *Play Original*, `P`).
- **Self-Contained Portable & Installed Releases**: Packaged Windows builds bundle static **FFmpeg** & **FFprobe** plus **Silero VAD v5**; Portable Mode keeps all settings, logs, and audio cache in a local data folder next to the executable with zero host `%APPDATA%` / `%TEMP%` footprint.
- **Projects & Exports**: Save/reload gzipped `.ttrim` projects (caching VAD analysis, waveform, transcript, and edits); export WAV, MP3, M4A, FLAC, or OGG with splice crossfades & optional EBU R128 LUFS loudness normalization, plus re-timed TXT, SRT, VTT, and JSON transcripts.

## Requirements

- **Packaged Windows Releases**: Windows (64-bit) only — **FFmpeg**, **FFprobe**, and **Silero VAD v5** are bundled.
- **Running from Source**: Windows (64-bit) with **Node.js 20+** and **FFmpeg** (`ffmpeg` and `ffprobe`) on `PATH` (or staged via `npm run prepare:ffmpeg`).
- **OpenRouter API Key**: Enter in Settings — encrypted locally with Windows DPAPI — or set `OPENROUTER_API_KEY` (optional; local VAD trimming works 100% offline).

## Quick Start & Scripts

```powershell
npm install
npm run dev            # Launch Electron + Vite in development mode
npm run build          # Build Electron main/preload/worker + React renderer
npm start              # Build and launch Electron
npm run build:launcher # Compile Windows native Transcript Trimmer.exe launcher
npm run prepare:ffmpeg # Stage static Windows x64 FFmpeg & FFprobe into resources/bin/
npm test               # Run Vitest unit test suite (21 tests across 3 suites)
npm run typecheck      # Run TypeScript type check
npm run dist:win       # Build NSIS installer, portable .exe, portable .zip & SHA256SUMS.txt into release/
npm run dist:portable  # Build portable .exe, portable .zip & SHA256SUMS.txt only
```

You can also launch directly via `Transcript Trimmer.exe` (or drag and drop any audio/video or `.ttrim` file onto it).
