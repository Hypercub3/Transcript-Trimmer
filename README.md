# Transcript Trimmer

Windows desktop application (Electron + React + TypeScript) that uses local **Silero VAD v5** neural voice detection and **OpenRouter Speech-to-Text** models to trim non-speech audio and edit recordings interactively by selecting transcript text on a unified, non-destructive timeline.

## Documentation

### Functional Documentation (Reference & Architecture)
- **[User Guide](docs/USER_GUIDE.md)** — Setup, UI controls, OpenRouter transcription, interactive transcript editing, waveform navigation, `.ttrim` projects, audio/subtitle export, keyboard shortcuts, and troubleshooting.
- **[Architecture & Developer Guide](docs/ARCHITECTURE.md)** — Process model, non-destructive timeline engine, Silero VAD v5 ONNX worker, FFmpeg media & export pipelines, OpenRouter chunking/parsing, DPAPI storage & `.ttrim` schema, IPC contract, and build/packaging scripts.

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
  - **Clean Edited** (`Ctrl+2`): Only surviving audio text
  - **Side-by-Side Diff** (`Ctrl+3`): Original full transcript synced alongside the trimmed result
- **Transcript Editing Tools**: Drag/Shift-select words to Cut or Keep (`Del`), `Alt+Click` to restore cut words, Karaoke follow-along + auto-scroll, Search + Cut All Matches (`Ctrl+F`), customizable Filler Word highlighter & one-click removal, double-click inline typo correction, and 60-step Undo/Redo (`Ctrl+Z` / `Ctrl+Y`).
- **Interactive Waveform Canvas**: Zoomable waveform (up to 80x) with shaded kept/cut regions, Silero VAD speech-probability curve overlay + live threshold lines, draggable cut edges for millisecond fine-tuning, `Shift+Drag` range selection, minimap pan bar, and live Skip-Cuts playback (*Preview Edited* vs. *Play Original*).
- **Projects & Exports**: Save/reload gzipped `.ttrim` projects (caching VAD analysis, waveform, transcript, and edits); export WAV, MP3, M4A, FLAC, or OGG with splice crossfades & optional EBU R128 LUFS loudness normalization, plus re-timed TXT, SRT, VTT, and JSON transcripts.

## Requirements

- Windows (64-bit) with **FFmpeg** (`ffmpeg` and `ffprobe`) on `PATH`
- **Node.js 20+** (for source/launcher runs)
- An **OpenRouter API Key** (enter in Settings — encrypted locally with Windows DPAPI — or set `OPENROUTER_API_KEY`; optional for local VAD-only trimming)

## Quick Start & Scripts

```powershell
npm install
npm run dev            # Launch Electron + Vite in development mode
npm run build          # Build Electron main/preload/worker + React renderer
npm start              # Build and launch Electron
npm run build:launcher # Compile Windows native Transcript Trimmer.exe launcher
npm test               # Run Vitest unit test suite
npm run typecheck      # Run TypeScript type check
npm run dist:win       # Package standalone Windows installer & portable .exe into release/
```

You can also launch directly via `Transcript Trimmer.exe` (or drag and drop any audio/video or `.ttrim` file onto it).
