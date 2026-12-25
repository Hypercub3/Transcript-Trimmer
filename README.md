# Transcript Trimmer

Windows desktop application (Electron + React + TypeScript) that uses local **Silero VAD v5** neural voice detection and **OpenRouter Speech-to-Text** models to trim non-speech audio and edit recordings interactively by selecting transcript text.

## Features
- **Local Silero VAD v5 (ONNX)**: Pre-computes speech probabilities on import so every timing & sensitivity slider updates the timeline instantaneously without re-transcribing.
- **Full Granular VAD & Timing Controls**: Speech Start & End (hysteresis) thresholds, Min Silence Duration, Min Speech Duration, Pre/Post Speech Padding, Merge Gap, Splice Crossfade, optional Transcript Word-Gap trimming, and Built-in + Custom Presets.
- **OpenRouter Speech-to-Text**: Live STT model picker (`GET /api/v1/audio/transcriptions/models`), word-level timestamps (`verbose_json`), optional Language & Speaker Diarization, automatic silence-boundary chunking for long files, and graceful segment-level timestamp fallback.
- **3 Switchable Transcript Views**:
  - **Inline / Markup**: Struck-through cuts + clickable inline silence chips (`[1.8s cut]`)
  - **Clean Edited**: Only surviving audio text
  - **Side-by-Side Diff**: Original full transcript synced alongside the trimmed result
- **Transcript Editing Tools**: Drag/Shift-select words to Cut or Keep (`Del`), Karaoke follow-along + auto-scroll, Search + Cut All Matches (`Ctrl+F`), customizable Filler Word highlighter & one-click removal, double-click inline typo correction, and full Undo/Redo (`Ctrl+Z` / `Ctrl+Y`).
- **Interactive Waveform Canvas**: Zoomable waveform with shaded kept/cut regions, Silero VAD speech-probability curve overlay + live threshold lines, draggable cut edges for millisecond fine-tuning, Shift+Drag range selection, minimap pan bar, and live Skip-Cuts playback (*Preview Edited* vs. *Play Original*).
- **Projects & Exports**: Save/reload `.ttrim` projects (caching VAD analysis, waveform, transcript, and edits); export WAV, MP3, M4A, FLAC, or OGG with splice crossfades & optional LUFS loudness normalization, plus re-timed TXT, SRT, VTT, and JSON transcripts.

## Requirements
- Windows with **FFmpeg** (`ffmpeg` and `ffprobe`) on `PATH`
- **Node.js 20+**
- An **OpenRouter API Key** (enter in Settings — encrypted locally with Windows DPAPI — or set `OPENROUTER_API_KEY`)

## Scripts
```powershell
npm install
npm run dev        # Launch Electron in development mode
npm run build      # Build Electron main/preload/worker + React renderer
npm start          # Build and launch Electron
npm test           # Run Vitest unit test suite
npm run dist:win   # Package standalone Windows installer & portable .exe into release/
```
