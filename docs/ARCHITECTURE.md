# Transcript Trimmer — Architecture & Developer Guide

This document describes the internal architecture, data pipelines, IPC contract, file formats, and build/test tooling for **Transcript Trimmer**.

---

## 1. System Architecture Overview

Transcript Trimmer is an **Electron + React + TypeScript** desktop application structured around strict context isolation (`contextIsolation: true`, `nodeIntegration: false`) and a shared pure-TypeScript **Timeline Engine**.

```mermaid
flowchart LR
    subgraph Renderer["Renderer Process (React 19 + Vite)"]
        App["App.tsx\n(State, Undo/Redo, 60fps RAF Playback, Hotkeys)"]
        Wave["WaveformCanvas.tsx\n(HTML5 Canvas + Minimap)"]
        VADUI["VadControlsPanel.tsx\n(Sliders & Presets)"]
        TransUI["TranscriptWorkspace.tsx\n(Inline / Clean / Diff Views)"]
        Modals["ExportModal, SettingsModal & ShortcutsModal"]
        AudioEl["HTMLAudioElement"]
    end

    subgraph Shared["Shared Pure Logic (src/shared/)"]
        Engine["timelineEngine.ts\n(Intervals, Remapping, SRT/VTT/TXT/JSON)"]
        Shortcuts["shortcuts.ts\n(Shortcut Registry, Search, Smart Skip Math)"]
        Types["types.ts\n(Models, Presets, Schemas)"]
    end

    Preload["preload.ts\n(contextBridge -> window.electronApi)"]

    subgraph Main["Main Process (Electron / Node 20)"]
        IPC["main.ts\n(IPC Handlers, Menu, Window)"]
        Portable["portable.ts\n(Portable Mode & Local Data Paths)"]
        Proto["ttrim-media:// Protocol\n(HTTP 206 Byte-Range Stream)"]
        FFmpeg["ffmpeg.ts\n(Probe, Decode, Peaks, Slice, Export)"]
        OR["openrouter.ts\n(Catalog, Chunking, STT Upload, Parse)"]
        Store["storage.ts\n(DPAPI safeStorage, Settings, .ttrim)"]
    end

    Worker["vadWorker.ts\n(Node Worker Thread + onnxruntime-node\nSilero VAD v5 ONNX)"]
    Bin["Bundled / System FFmpeg & FFprobe"]
    API["OpenRouter API\n(/api/v1/audio/transcriptions)"]

    App --> Wave & VADUI & TransUI & Modals & AudioEl
    App --> Engine & Shortcuts
    App <--> Preload
    Preload <--> IPC
    AudioEl -- "ttrim-media://media/<token>" --> Proto
    IPC --> Portable & FFmpeg & OR & Store & Worker
    IPC --> Engine
    FFmpeg --> Bin
    OR --> API
    OR --> FFmpeg
```

---

## 2. Repository Structure

| Path | Responsibility |
| --- | --- |
| `src/shared/types.ts` | Canonical TypeScript interfaces (`VadConfig`, `ManualOverride`, `WordToken`, `TranscriptData`, `VadAnalysisData`, `WaveformData`, `ProjectFileData`, `AppSettings`, etc.), built-in VAD presets, and default filler words. |
| `src/shared/timelineEngine.ts` | Deterministic, pure-function timeline math shared by both Main (export re-timing) and Renderer (live preview & editing). |
| `src/shared/shortcuts.ts` | Centralized keyboard shortcut registry (`KEYBOARD_SHORTCUTS`), category/synonym search filtering (`filterShortcuts`), playback rate constants, segment jumping (`findPreviousKeptSegmentTime` / `findNextKeptSegmentTime`), and Preview-Edited-aware skip calculation (`computeSkipTargetTime`). |
| `src/main/main.ts` | Electron lifecycle, Portable Mode initialization, BrowserWindow setup, native application menu, `ttrim-media://` byte-range protocol handler, worker spawning (including `app.asar.unpacked` resolution), startup file opening, and all `ipcMain.handle` endpoints. |
| `src/main/portable.ts` | Detects Portable Mode (`PORTABLE_EXECUTABLE_DIR`, sibling `portable.flag`, `--portable`, or `TRANSCRIPT_TRIMMER_PORTABLE=1`) before `app.whenReady()` and redirects `userData`, `sessionData`, `logs`, and FFmpeg temp caches into a local data folder with read-only media fallback. |
| `src/main/preload.ts` | Context-isolated `contextBridge` exposing typed `window.electronApi` methods and progress/menu event subscriptions. |
| `src/main/vadWorker.ts` | Dedicated Node `worker_threads` script executing `resources/models/silero_vad.onnx` via `onnxruntime-node` on CPU without blocking the main/UI thread. |
| `src/main/ffmpeg.ts` | FFmpeg/FFprobe discovery (bundled `resources/bin/` first), media probing, playback audio caching, 16 kHz mono Float32 PCM decoding, waveform peak generation, STT audio chunking, and single-pass / batched `filter_complex` audio export. |
| `src/main/openrouter.ts` | Live STT model catalog fetching & capability inference, VAD-guided silence-boundary chunk planning, multipart/JSON audio upload with fallback, response parsing, and proportional word timing interpolation. |
| `src/main/storage.ts` | User preferences (`settings.json`), Windows DPAPI-encrypted OpenRouter API key (`secrets.json`), active portable storage metadata, and gzipped `.ttrim` project persistence. |
| `src/renderer/App.tsx` | Top-level application state, undo/redo history (60 snapshots), debounced VAD slider commits, 60 fps `requestAnimationFrame` skip-cuts playback loop, full keyboard shortcut dispatch, and drag-and-drop handling. |
| `src/renderer/components/WaveformCanvas.tsx` | Dual HTML5 canvases (main waveform + VAD overlay + threshold lines + draggable edges + Shift-drag selection, and minimap pan bar) plus transport, zoom, and mute/volume controls. |
| `src/renderer/components/VadControlsPanel.tsx` | Granular VAD/timing sliders, built-in and custom preset management, transcript word-gap toggle, and live trim metrics. |
| `src/renderer/components/TranscriptWorkspace.tsx` | OpenRouter STT toolbar, 3 view modes (`inline`, `clean`, `diff`) with `Show cuts / Hide cuts` strikethrough toggle, word drag/Shift selection, search + bulk cut, filler drawer, inline typo editor, and karaoke auto-scroll. |
| `src/renderer/components/ExportModal.tsx` | Audio format/bitrate/crossfade/LUFS controls, re-timed transcript checkboxes, progress bar, and Explorer reveal. |
| `src/renderer/components/SettingsModal.tsx` | DPAPI API key entry/test, default filler words, Light/Dark theme selector, active Portable/Standard storage indicator, and FFmpeg/VAD diagnostics. |
| `src/renderer/components/ShortcutsModal.tsx` | Searchable keyboard shortcuts reference modal (`?` / `Ctrl+/`) grouped by category with live match counts. |
| `launcher/Launcher.cs` | Lightweight C# WinForms executable (`Transcript Trimmer.exe`) that verifies `node_modules/electron`, auto-builds missing bundles, and forwards drag-and-drop file arguments to Electron. |
| `scripts/` | Build, FFmpeg staging & release scripts (`build-electron.mjs`, `build-launcher.mjs`, `prepare-ffmpeg.mjs`, `build-release.mjs`, `dev.mjs`, `generate-icon.ps1`). |
| `resources/` | Bundled `models/silero_vad.onnx` (~2.2 MB), multi-size Windows `icon.ico`, and gitignored `bin/` (`ffmpeg.exe`, `ffprobe.exe`) staged for releases. |
| `tests/` | Vitest unit test suites: `timelineEngine.test.ts` (VAD, overrides, word-gap cuts, remapping, exports, chunking), `portable.test.ts` (Portable Mode detection & fallback), and `shortcuts.test.ts` (shortcut search filtering, segment jumps, Preview-Edited skip math). |

---

## 3. Unified Non-Destructive Timeline Engine

All timeline computations live in `src/shared/timelineEngine.ts` and operate on original-timeline timestamps (in seconds). Because `computeEffectiveKeptIntervals` runs in **< 2 ms** even on multi-hour recordings, every UI change recomputes the full timeline reactively via `useMemo`.

### Evaluation Pipeline (`computeEffectiveKeptIntervals`)

1. **Base VAD Kept Intervals (`computeVadKeptIntervals`)**:
   - Iterates Silero VAD frame probabilities (`hopSec = 512 / 16000 = 0.032s`).
   - **Hysteresis State Machine:** Enters speech when `p >= startThreshold`; remains in speech while `p >= endThreshold`. Once `p < endThreshold`, tracks `silenceStart` and closes the speech interval at `silenceStart` only after silence persists for `>= minSilenceMs`.
   - **Short-Burst Rejection:** Drops raw speech segments shorter than `minSpeechMs`.
   - **Padding:** Expands each surviving segment backward by `prePadMs` and forward by `postPadMs`, clamped to `[0, totalDuration]`.
   - **Merging:** Runs `normalizeIntervals(..., mergeGapSec, 0.01)` to sort and merge intervals separated by `<= mergeGapMs`.
2. **Optional Transcript Word-Gap Cuts (`computeTranscriptWordGapCuts`)**:
   - When `vadConfig.useTranscriptWordGaps` is enabled and transcript words exist, identifies leading, inter-word, and trailing gaps `>= minSilenceMs`.
   - Subtracts each gap's inner span `[prevEnd + postPadSec, nextStart - prePadSec]` from `kept`.
3. **Chronological Manual Overrides**:
   - Replays `manualOverrides` in array order:
     - `action === 'keep'` → `unionInterval(kept, ov, totalDuration)`
     - `action === 'cut'` → `subtractInterval(kept, ov, totalDuration)`
   - Because overrides replay last, manual word cuts, gap toggles, and waveform edge drags always take precedence over subsequent VAD slider adjustments.
4. **Final Normalization**:
   - Merges touching intervals within `2 ms` and removes slivers `< 10 ms`.

### Crossfade & Timestamp Remapping
- **`effectiveCrossfadeSec(segA, segB, requested)`**: Caps crossfade duration to `min(requested, 0.4 * lenA, 0.4 * lenB)` so short clips never invert or fail FFmpeg `acrossfade`.
- **`computeTrimmedDuration(kept, crossfadeSec)`**: Sums kept segment lengths minus effective crossfade overlap at each splice.
- **`mapOriginalToTrimmedTime(origTime, kept, crossfadeSec)`**: Projects any original timestamp onto the exported timeline; timestamps inside a cut clamp to the collapsed splice point.
- **`findNextKeptTime(origTime, kept)`**: Used by the 60 fps playback loop to skip cut regions in *Preview Edited* mode (returns `null` when past the final kept segment).
- **`getIntervalCutRatio(start, end, kept)`**: Computes fraction `[0, 1]` of an interval removed by cuts. Words are considered cut when `cutRatio >= 0.5`; inline gap chips are marked cut when `cutRatio >= 0.45`.

### Re-timed Transcript & Subtitle Generation
- **`computeRetimedWords`**: Excludes cut words (`cutRatio >= 0.5`), substitutes `editedText ?? text`, and maps `start`/`end` to the trimmed timeline (guaranteeing minimum word span of `20 ms`).
- **`buildRetimedCues`**: Groups re-timed words into subtitle cues breaking on:
  - speaker changes,
  - inter-word pauses `> 0.9s`,
  - cumulative cue length `> 72` characters,
  - cue duration `> 5.5s`, or
  - sentence-ending punctuation (`[.!?]$`) after at least 4 words.
- Generators: `generateRetimedTxt` (paragraphs broken on speaker changes or pauses `> 2.0s`), `generateRetimedSrt`, `generateRetimedVtt`, and `generateRetimedJson`.

---

## 4. Local Silero VAD v5 Worker (`src/main/vadWorker.ts`)

1. Main process decodes any input audio/video to `16 kHz` mono `Float32` PCM (`decodeToPcm16kMono`).
2. `main.ts` copies the PCM into a dedicated `ArrayBuffer` and transfers it zero-copy (`transferList`) to a Node `Worker` running `dist-electron/vadWorker.js`.
3. The worker loads `resources/models/silero_vad.onnx` using `onnxruntime-node` (`executionProviders: ['cpu']`, single-threaded intra/inter op for predictable latency).
4. **Silero v5 Inference Loop:**
   - Frame size: `512` samples (`32 ms` at `16 kHz`).
   - Context window: `64` trailing samples from the previous frame prepended to each frame (`input` shape `[1, 576]`).
   - Recurrent hidden state: `state` tensor of shape `[2, 1, 128]` (`float32`), updated from `results.stateN` every step.
   - Sample rate tensor: scalar `int64` (`16000`).
   - Outputs `probabilities: number[]` clamped to `[0, 1]` rounded to 4 decimal places.
5. Sends `{ type: 'progress', percent }` every 4% (mapped to `45%–99%` of the overall media load progress bar) and `{ type: 'done', data: VadAnalysisData }` on completion.

---

## 5. FFmpeg Media Pipeline & `ttrim-media://` Protocol

### Executable Discovery (`src/main/ffmpeg.ts`)
Searches in order for `ffmpeg.exe` / `ffprobe.exe`:
1. `<process.resourcesPath>/bin/`
2. Directories in `process.env.PATH`
3. Windows common install paths: `C:\ProgramData\chocolatey\bin`, `C:\ffmpeg\bin`, `%USERPROFILE%\scoop\shims`

### Playback Stream & Custom Protocol
- **`ensurePlaybackFile`**: Files without video streams whose extension is in `{.wav, .mp3, .m4a, .flac, .ogg, .webm}` are streamed directly. Video containers or other codecs are transcoded once into `%TEMP%\transcript-trimmer-cache\playback-<sha1>.{wav|m4a}` (lossless `pcm_s16le` WAV for `<= 25 min` for sample-exact seeking; `192k` AAC M4A with `+faststart` for longer files).
- **`ttrim-media://media/<token>`**: Registered as a privileged streamable scheme in `main.ts`. Maps random 24-hex-char tokens to local file paths and serves full **HTTP `206 Partial Content`** (`Range` / `Content-Range` / `Accept-Ranges: bytes`) responses using Node `Readable.toWeb`, enabling instant scrubbing in Chromium's `<audio>` element without exposing arbitrary filesystem paths to the renderer.

### Waveform Peak Extraction
`computeWaveformPeaks` computes ~80 buckets/sec clamped to `[1500, 48000]` buckets so zoomed views remain sharp while keeping `.ttrim` files compact. If the global peak amplitude is `< 0.7`, peaks are soft-normalized to `0.92` so quiet recordings remain visually legible.

### Export Filter Graph & Hierarchical Batching
`exportTrimmedAudio` builds an FFmpeg `-filter_complex_script` file (avoiding Windows command-line length limits):
- Slices each kept interval with `[0:a]atrim=start=...:end=...,asetpts=PTS-STARTPTS[sN]`.
- Joins segments via chained `acrossfade=d=...:c1=tri:c2=tri` (when `crossfadeSec > 0.001` and effective crossfade `>= 2 ms`) or `concat=n=...:v=0:a=1`.
- Optionally appends `loudnorm=I=<targetLufs>:TP=-1.5:LRA=11`.
- Streams FFmpeg `-progress pipe:1` (`out_time_us=...`) to compute real-time export percentage.
- **Large Edit Batching:** If `keptIntervals.length > 65`, splits intervals into batches of 65, renders lossless intermediate `pcm_s16le` WAVs in a temporary work directory, then joins the batch WAVs with crossfades, optional `loudnorm`, and the final target codec (`wav`, `mp3`, `m4a`, `flac`, `ogg`). Temporary files are always cleaned up in a `finally` block.

---

## 6. OpenRouter Speech-to-Text Pipeline (`src/main/openrouter.ts`)

### Model Catalog (`listOpenRouterSttModels`)
- Queries `GET https://openrouter.ai/api/v1/audio/transcriptions/models` (12s timeout).
- Infers `supportsWordTimestamps` and `supportsDiarization` by inspecting `output_modalities[].supported_parameters` (`timestamp_granularities`, `diarize`/`diarization`/`speaker_labels`) with description/model-ID heuristics as fallback.
- Formats per-minute pricing if present, sorts word-timestamp models first, and falls back to 6 built-in STT models (`FALLBACK_STT_MODELS`) if the catalog is unreachable or empty.

### Silence-Boundary Chunking (`planAudioChunks`)
- Files `<= 420s` (target `360s` + `60s` grace) upload as a single chunk.
- Longer files are split around every `360s` by searching a `±45s` window in `vad.probabilities` using a 7-frame (~224 ms) moving average plus a small distance penalty (`0.02`) to select the quietest pause center.
- Each chunk is encoded via FFmpeg to `16 kHz` mono `64 kbps` MP3 (`sliceAudioChunkForStt`).

### Upload & Response Parsing
1. **Primary Request:** `POST /api/v1/audio/transcriptions` using `multipart/form-data` with `response_format=verbose_json`, `timestamp_granularities[]=word`, `timestamp_granularities[]=segment`, plus optional `language` and `diarize=true` (90s timeout).
2. **Automatic Fallback:** If the endpoint rejects multipart with HTTP `400`, `415`, or `422`, retries with `application/json` using base64 `input_audio: { data, format: 'mp3' }`.
3. **Parsing & Timestamp Alignment (`parseOpenRouterSttResponse`):**
   - Adds each chunk's `offsetSec` to all segment and word timestamps.
   - Reads words from top-level `payload.words` or nested `segments[].words` (inheriting segment `speaker` labels when absent on word objects).
   - **Segment-Only Fallback:** If no word timestamps are returned, `interpolateWordsFromSegment` distributes timestamps proportionally by alphanumeric character length across each segment (or across the whole chunk if only plain `text` is returned) and sets `estimatedWordTimings = true`.
   - Sorts all stitched words monotonically and clamps to `[0, totalDuration]`.

---

## 7. Persistence, Security & `.ttrim` Schema (`src/main/storage.ts`)

Files stored under Electron's `app.getPath('userData')`:
- **`settings.json`**: Persists `customPresets`, `defaultFillerWords`, `lastModel`, and `theme` (`'dark' | 'light'`).
- **`secrets.json`**: Stores the OpenRouter API key as `encryptedApiKeyBase64` using Electron's `safeStorage.encryptString` (backed by **Windows DPAPI**). Falls back to `plainApiKey` only if OS encryption is unavailable. Lookup precedence: stored encrypted key → stored plain key → `process.env.OPENROUTER_API_KEY`.

### `.ttrim` Project Format (v1)
Saved as gzip-compressed UTF-8 JSON (compression level 6); `loadProjectFile` auto-detects the gzip magic header (`0x1f 0x8b`) and also accepts uncompressed JSON.

```ts
interface ProjectFileData {
  version: 1;
  savedAt: string;                  // ISO timestamp
  sourceFilePath: string;           // Absolute path to original media
  sourceFileName: string;
  vadConfig: VadConfig;
  manualOverrides: ManualOverride[];
  vadAnalysis: VadAnalysisData | null;
  waveform: WaveformData | null;
  transcript: TranscriptData | null; // Includes inline editedText on words
  fillerWords: string[];
  transcribeOptions: TranscribeOptions;
}
```

---

## 8. IPC Contract (`src/main/preload.ts` ↔ `src/main/main.ts`)

### Request / Response (`ipcRenderer.invoke` → `ipcMain.handle`)

| Channel | Arguments | Return Value |
| --- | --- | --- |
| `media:openDialog` | — | `string \| null` |
| `media:load` | `filePath: string` | `{ media: MediaInfo, waveform: WaveformData, vad: VadAnalysisData }` |
| `media:prepareOnly` | `filePath: string` | `MediaInfo` (used when reopening `.ttrim` projects) |
| `openrouter:listModels` | — | `{ models: OpenRouterSttModel[], fromLiveCatalog: boolean, warning?: string }` |
| `openrouter:transcribe` | `{ filePath, duration, vad, options }` | `TranscriptData` |
| `project:saveDialog` | `defaultName: string` | `string \| null` |
| `project:save` | `{ filePath: string, data: ProjectFileData }` | `void` |
| `project:openDialog` | — | `string \| null` |
| `project:load` | `filePath: string` | `ProjectFileData` |
| `export:choosePath` | `{ defaultName: string, format: string }` | `string \| null` |
| `export:run` | `{ inputPath, keptIntervals, options, transcript }` | `ExportResult` |
| `settings:get` | — | `AppSettings` |
| `settings:setApiKey` | `apiKey: string` | `AppSettings` |
| `settings:save` | `Partial<PersistedSettings>` | `AppSettings` |
| `shell:showInFolder` | `filePath: string` | `void` |

Additionally, `window.electronApi.getPathForFile(file)` wraps Electron's `webUtils.getPathForFile` to resolve native file paths from drag-and-drop `File` objects safely under context isolation.

### Main → Renderer Events (`ipcRenderer.on`)

| Channel | Payload | Purpose |
| --- | --- | --- |
| `vad:progress` | `{ percent: number, message: string }` | Streaming progress during media import & Silero VAD inference. |
| `transcribe:progress` | `TranscribeProgress` | Per-chunk progress (`chunking`, `uploading`, `stitching`, `done`). |
| `export:progress` | `ExportProgress` | Real-time FFmpeg encoding & batch progress. |
| `menu:action` | `string` | Dispatches native menu commands (`open-media`, `open-project`, `save-project`, `export`, `settings`, `undo`, `redo`, `find`, `transcribe`, `view-inline`, `view-clean`, `view-diff`, `toggle-theme`, `shortcuts`). |
| `startup:openFile` | `string` | Opens a media or `.ttrim` file passed via command-line / drag-onto-`.exe`. |

---

## 9. Renderer Implementation Notes

- **60 fps Skip-Cuts Loop (`App.tsx`):** While playing, a `requestAnimationFrame` loop checks `audio.currentTime` against `keptIntervals` via `findNextKeptTime`. Whenever `previewEdited` is active and the playhead enters a cut region (`nextKept > t + 0.025`), it seeks instantaneously to `nextKept` and pauses automatically after the final kept segment.
- **Undo / Redo Grouping (`App.tsx`):** Maintains up to `60` `EditSnapshot` entries (`vadConfig`, `manualOverrides`, `wordEdits`). Continuous VAD slider drags are debounced by `400 ms` so a single drag gesture records as one undoable step.
- **High-DPI Canvas (`WaveformCanvas.tsx`):** Uses `ResizeObserver` + `window.devicePixelRatio` scaling. Edge hit-testing checks within `±7 px` of kept segment boundaries and constrains dragging between adjacent segment boundaries (`10–20 ms` minimum clearance) while rendering a live preview before committing a `ManualOverride` on `mouseup`.
- **Karaoke Highlighting (`TranscriptWorkspace.tsx`):** Uses binary search over sorted `words` to locate `activeWordId` in `O(log n)` per animation frame and invokes `scrollIntoView({ block: 'nearest', behavior: 'smooth' })` only when the active word changes.

---

## 10. Build, Test & Packaging

### NPM Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Runs `scripts/dev.mjs`: builds Electron bundles, starts Vite on `http://localhost:5173`, and launches Electron with `VITE_DEV_SERVER_URL`. |
| `npm run dev:renderer` | Runs the Vite renderer dev server standalone. |
| `npm run build:electron` | Bundles `src/main/main.ts`, `preload.ts`, and `vadWorker.ts` into `dist-electron/*.js` (CJS, Node 20 target, sourcemaps, externalizing `electron` & `onnxruntime-node`) via `esbuild`. |
| `npm run build:renderer` | Builds the React frontend into `dist/` via Vite. |
| `npm run build` | Runs `build:electron` and `build:renderer`. |
| `npm run build:launcher` | Runs `scripts/build-launcher.mjs`: generates `resources/icon.ico` if missing (`scripts/generate-icon.ps1`) and compiles `launcher/Launcher.cs` into `Transcript Trimmer.exe` using Windows `.NET Framework csc.exe`. |
| `npm run prepare:ffmpeg` | Runs `scripts/prepare-ffmpeg.mjs`: stages standalone static Windows x64 `ffmpeg.exe` and `ffprobe.exe` into gitignored `resources/bin/` for offline release packaging. |
| `npm start` | Runs `npm run build` then launches `electron .`. |
| `npm test` | Executes the Vitest unit test suite (`tests/timelineEngine.test.ts`, `tests/portable.test.ts`, `tests/shortcuts.test.ts`). |
| `npm run typecheck` | Runs TypeScript type checking (`tsc --noEmit`). |
| `npm run dist:win` | Runs `scripts/build-release.mjs`: stages static FFmpeg, builds production bundles, runs `electron-builder --win nsis portable --x64` (bundling `resources/models`, `resources/bin`, `icon.ico` as `extraResources`, unpacking `vadWorker.js` + `onnxruntime-node`/`onnxruntime-common` from ASAR, and pruning non-win32/x64 ONNX binaries), assembles the zero-extraction Portable Folder + `.zip` with `portable.flag`, and writes `release/SHA256SUMS.txt`. |
| `npm run dist:portable` | Runs `scripts/build-release.mjs --portable-only` to generate the single-file portable `.exe`, portable folder/ZIP, and `SHA256SUMS.txt` without the NSIS installer. |
