# Transcript Trimmer — User Guide

Transcript Trimmer is a Windows desktop application that combines local **Silero VAD v5** neural voice detection with **OpenRouter Speech-to-Text** transcription on a **unified, non-destructive timeline**. You can automatically remove silence and non-speech noise with real-time sliders, transcribe the recording once, cut or restore audio by editing the transcript text, fine-tune cut edges directly on the waveform, and export clean audio alongside re-timed subtitles and transcripts.

> **Looking to learn *why* the settings work?** See the separate educational guides under `docs/learn/`: [Personalization & Audio-Tuning Guide](learn/PERSONALIZATION_AND_TUNING.md), [Transcription Models, Workflows & Privacy](learn/TRANSCRIPTION_AND_WORKFLOWS.md), and the [Glossary](learn/GLOSSARY.md).

---

## Table of Contents

1. [Requirements & Setup](#1-requirements--setup)
2. [Launching the Application](#2-launching-the-application)
3. [Importing Audio or Video](#3-importing-audio-or-video)
4. [Tuning Silero VAD & Trim Controls](#4-tuning-silero-vad--trim-controls)
5. [Transcribing with OpenRouter](#5-transcribing-with-openrouter)
6. [Editing with the Interactive Transcript](#6-editing-with-the-interactive-transcript)
7. [Waveform Visualization & Playback](#7-waveform-visualization--playback)
8. [Saving & Reopening Projects (.ttrim)](#8-saving--reopening-projects-ttrim)
9. [Exporting Trimmed Audio & Transcripts](#9-exporting-trimmed-audio--transcripts)
10. [Settings & Appearance](#10-settings--appearance)
11. [Keyboard Shortcuts & Mouse Gestures](#11-keyboard-shortcuts--mouse-gestures)
12. [Troubleshooting](#12-troubleshooting)

---

## 1. Requirements & Setup

### System Requirements
- **Windows** (64-bit)
- **Packaged Releases (Installer / Portable):** Completely self-contained — **FFmpeg**, **FFprobe**, and **Silero VAD v5** are bundled, with no Node.js or external `PATH` setup required.
- **Running from Source:** **Node.js 20+** and **FFmpeg** (`ffmpeg.exe` and `ffprobe.exe`) on your `PATH` (Transcript Trimmer also checks its bundled `resources\bin` folder, `C:\ProgramData\chocolatey\bin`, `C:\ffmpeg\bin`, and `%USERPROFILE%\scoop\shims`).
- **OpenRouter API Key** (required only for speech-to-text transcription; local Silero VAD trimming and waveform editing work completely offline without an API key).

### Installing Dependencies (Source Checkout)
```powershell
npm install
```

### Configuring Your OpenRouter API Key
You can supply your API key in either of two ways:
1. **In-App Settings (Recommended):** Click **Settings** in the top bar (or press `Ctrl+,`), paste your `sk-or-v1-...` key, and click **Save Key**. On Windows, the key is encrypted locally using **Windows DPAPI** (`safeStorage`) before being written to disk. Click **Test** to verify connectivity and load the live STT model catalog.
2. **Environment Variable:** Set `OPENROUTER_API_KEY` in your Windows environment. If no key is saved in Settings, Transcript Trimmer automatically reads `OPENROUTER_API_KEY`.

---

## 2. Launching the Application

- **Native Windows Launcher:** Double-click `Transcript Trimmer.exe` in the project root. You can also **drag and drop an audio/video file or `.ttrim` project directly onto `Transcript Trimmer.exe`** to open it immediately on startup. (If `dist/` or `dist-electron/` hasn't been built yet, the launcher builds them automatically.)
- **From Terminal:**
  - `npm start` — Builds Electron + React bundles and launches the app.
  - `npm run dev` — Starts Vite with hot reload and opens Electron in development mode.
- **Packaged Installer / Portable Builds:** Run `npm run dist:win` to build the standalone NSIS installer, single-file portable `.exe`, zero-extraction portable folder & `.zip`, and `SHA256SUMS.txt` in `release/`.
- **Portable Mode:** When launched from the single-file portable `.exe`, a folder containing `portable.flag`, or with `--portable`, Transcript Trimmer keeps all settings, logs, and audio caches inside a local data directory next to the executable instead of host `%APPDATA%` / `%TEMP%`. You can inspect the active storage mode and folder path in **Settings (`Ctrl+,`)**.

---

## 3. Importing Audio or Video

Open a recording using any of these methods:
- Click **Open Media** in the top bar or press `Ctrl+O`.
- Drag and drop a file anywhere onto the application window.
- Drag a file onto `Transcript Trimmer.exe`.

### Supported Media Formats
- **Audio:** `.wav`, `.mp3`, `.m4a`, `.flac`, `.ogg`, `.aac`, `.wma`, `.opus`, `.aiff`, `.webm`
- **Video (audio track extracted automatically):** `.mp4`, `.mkv`, `.mov`, `.avi`, `.wmv`

### What Happens on Import
When you load a file, Transcript Trimmer performs three local steps automatically:
1. **Inspects media metadata** with `ffprobe` (duration, sample rate, channels, codec).
2. **Prepares a seekable playback stream** (plays natively supported audio directly; extracts audio from video or unsupported containers to a cached temp file in `%TEMP%\transcript-trimmer-cache`).
3. **Decodes 16 kHz mono PCM** to build the high-resolution waveform and run **Silero VAD v5** (local ONNX neural model on a background worker thread).

Because Silero VAD probabilities are pre-computed once on import, dragging any VAD or timing slider updates the entire timeline instantaneously (< 2 ms) without re-analyzing or re-transcribing.

---

## 4. Tuning Silero VAD & Trim Controls

The left sidebar (**Silero VAD & Trim Controls**) controls automatic non-speech removal. Silero VAD evaluates speech probability (0–100%) on every 32 ms frame rather than relying on raw volume, which keeps quiet speech intact while rejecting loud clicks, mic bumps, and non-speech background noise.

### Granular Sliders

| Control | Range (Step) | Default | What It Does |
| --- | --- | --- | --- |
| **Speech Start Threshold** | 5% – 95% (1%) | `50%` | Speech probability required to open a kept speech segment. |
| **Speech End Threshold** | 5% – 95% (1%) | `35%` | Lower hysteresis threshold below which speech ends, preventing soft trailing words from getting clipped. Always clamped `<= Speech Start Threshold`. |
| **Min Silence to Trim** | 50 – 4000 ms (25 ms) | `500 ms` | How long probability must stay below the End Threshold before the pause is cut. |
| **Min Speech Duration** | 30 – 1500 ms (10 ms) | `180 ms` | Discards isolated speech bursts/blips shorter than this duration. |
| **Pre-Speech Pad** | 0 – 800 ms (10 ms) | `120 ms` | Buffer kept before speech onset so leading consonants stay crisp. |
| **Post-Speech Pad** | 0 – 800 ms (10 ms) | `150 ms` | Buffer kept after speech ends so trailing syllables decay naturally. |
| **Merge Gap Threshold** | 0 – 1500 ms (10 ms) | `150 ms` | Merges adjacent kept segments separated by less than this gap. |
| **Splice Crossfade** | 0 – 120 ms (1 ms) | `15 ms` | Triangular audio crossfade applied across every cut splice on export (automatically capped to 40% of each neighboring clip). |

### Built-in & Custom Presets

| Preset | Start / End | Min Silence | Min Speech | Pre / Post Pad | Merge Gap | Crossfade | Word-Gap Trim |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Natural Conversation** *(default)* | 50% / 35% | 500 ms | 180 ms | 120 / 150 ms | 150 ms | 15 ms | Off |
| **Tight / Jump-Cut** | 52% / 38% | 250 ms | 120 ms | 60 / 80 ms | 80 ms | 12 ms | On |
| **Podcast / Relaxed** | 45% / 30% | 900 ms | 220 ms | 200 / 250 ms | 250 ms | 20 ms | Off |
| **Aggressive Noise Rejection** | 68% / 50% | 350 ms | 250 ms | 100 / 120 ms | 120 ms | 15 ms | Off |

- **Save Custom Preset:** Adjust any sliders, click the **Save** icon next to the preset dropdown, type a name, and press `Enter` or click **Save**.
- **Delete Custom Preset:** Select a saved custom preset and click the **Trash** icon.
- **Reset:** Click **Reset** in the sidebar header to restore *Natural Conversation* defaults.

### Transcript Word-Gap Trimming
Enable **Also trim transcript word gaps** (requires a transcript) to additionally cut pauses between consecutive transcribed words that exceed **Min Silence to Trim** (preserving **Pre-Speech Pad** and **Post-Speech Pad**). This is useful when heavy room noise tricks VAD into staying active during pauses.

### Live Summary & Manual Override Precedence
At the bottom of the sidebar, the live summary shows **Kept Segments**, **Time Removed** (duration and `%`), **Trimmed Length**, and **Manual Overrides** count.

> **Important:** Any manual **Cut** or **Keep** action you make (in the transcript or on the waveform) is stored as an ordered override that **always takes precedence** over VAD sliders. You can freely readjust VAD sliders later without losing your manual text cuts or restorations. Use **Clear N Manual Overrides** to reset manual edits back to pure VAD output.

---

## 5. Transcribing with OpenRouter

At the top of the right-hand transcript pane:
1. **Model Picker:** Displays live Speech-to-Text models fetched from OpenRouter (`GET /api/v1/audio/transcriptions/models`), sorted with word-timestamp-capable models first. Each entry shows capability tags:
   - `[Words]` — Supports word-level timestamps (recommended for frame-accurate word cutting, e.g., Whisper or Deepgram).
   - `[Segment-only]` — Returns segment timestamps only; Transcript Trimmer automatically estimates proportional word timings and shows a notice banner.
   - `[Diarize]` — Supports speaker identification.
   - Pricing per minute (when provided by the OpenRouter catalog).
   - Click the **Refresh** button to reload the live catalog. If offline or unreachable, built-in fallback STT models (Whisper Large v3 Turbo, Whisper-1, Whisper Large v3, Deepgram Nova 3/2, Mistral Voxtral Mini) are available.
2. **Language Hint:** Choose `Auto-detect` or pick a specific language (`en`, `es`, `fr`, `de`, `pt`, `it`, `nl`, `ja`, `ko`, `zh`, `hi`).
3. **Diarize:** Check **Diarize** to request speaker labels when supported by the selected model.
4. Click **Transcribe with OpenRouter** (or **Re-Transcribe** to switch models).

### Automatic Smart Chunking for Long Recordings
For recordings longer than ~7 minutes, Transcript Trimmer automatically splits the audio into ~6-minute chunks (64 kbps 16 kHz mono MP3) at the **lowest Silero VAD speech-probability points** near each boundary. This prevents mid-word splits, keeps uploads well within OpenRouter's size and timeout limits, and stitches all word timestamps seamlessly back onto the original timeline.

---

## 6. Editing with the Interactive Transcript

Once transcribed, the transcript stays continuously synchronized with both audio playback and the waveform.

### Three Switchable Views
Switch views from the toolbar or the **View** menu:
- **Inline / Markup (`Ctrl+1`):** Descript-style editing view. Cut words appear struck-through and dimmed in place; non-speech pauses appear as clickable inline chips (e.g., `1.8s cut` or `0.5s kept`).
- **Clean Edited (`Ctrl+2`):** Displays the surviving words that will appear in your exported audio, with a **Show cuts / Hide cuts (`D`)** toggle in the **Trimmed Result** header to show or hide all cut/filtered words (manual deletes, VAD cuts, and waveform cuts) as strikethroughs without pause chips.
- **Side-by-Side (`Ctrl+3`):** Displays the full Original Transcript (with inline markup) on the left and the surviving Trimmed Result on the right (including live word counts and the **Show cuts / Hide cuts** strikethrough toggle).

### Selecting, Cutting & Restoring Words
- **Seek:** Click any word to move the playhead to that word's start timestamp.
- **Select Multiple Words:** Click and drag across words, or click a start word and `Shift+Click` an end word.
- **Cut Selected:** Press `Delete` or `Backspace`, or click **Cut Selected** in the toolbar. Adjacent selected words within 350 ms are grouped into a single clean cut interval (removing the tiny gaps between them as well).
- **Restore / Keep Selected:** Select cut words and click **Keep Selected** — or **`Alt+Click`** any struck-through cut word to restore it immediately.
- **Toggle Pause Chips:** In Inline or Side-by-Side view, click any `Xs cut` chip to restore that pause, or click any `Xs kept` chip to cut it.

### Search & Bulk Cut (`Ctrl+F`)
Type any single word or multi-word phrase into **Find in transcript...**. All matches highlight across the transcript with a match counter. Click **Cut Matches (N)** to remove every matching occurrence from the audio in one click.

### Filler Word Removal
1. Click **Fillers** in the transcript toolbar to open the Filler Words drawer.
2. Edit the comma-separated filler list (defaults: `um, uh, er, ah, hmm, hm, mm, uhh, umm`) and press `Enter` (or click away) to apply.
3. Toggle **Highlight** to highlight detected fillers in the transcript.
4. Click **Cut All Fillers (N)** to cut every remaining filler word from the audio in one click.

*(You can change your default filler word list for all new projects in **Settings**.)*

### Inline Typo Correction
- **Double-click** any word to edit its spelling inline (does not affect audio timing).
- Press `Enter` or click outside to save; press `Escape` to cancel.
- Edited words are preserved in `.ttrim` projects and exported into `.txt`, `.srt`, `.vtt`, and `.json` files.

### Karaoke Follow-Along & Undo/Redo
- During playback, the currently spoken word highlights in real time and automatically scrolls into view to follow playback.
- Use **Undo (`Ctrl+Z`)** and **Redo (`Ctrl+Y`)** to step through up to **60** edit snapshots (covering VAD slider changes, manual cuts/keeps, waveform drags, and typo edits).

---

## 7. Waveform Visualization & Playback

The top panel provides a high-DPI interactive waveform synced to the transcript.

### Visual Legend
- **Green bars & vertical boundary handles:** Kept audio segments.
- **Rose/red shaded regions:** Cut audio regions.
- **Blue curve (toggleable via `VAD Curve`):** Local Silero VAD speech probability (0–100%) per frame.
- **Dashed horizontal lines:** Live **Start** (green) and **End** (amber) VAD probability thresholds that move as you drag the sliders.
- **White vertical cursor with blue triangle:** Current playhead position.

### Direct Waveform Editing & Navigation
- **Seek:** Click anywhere on the waveform canvas.
- **Drag Cut Edges:** Hover near any green segment start/end edge until the cursor becomes `↔`, then drag left or right for millisecond fine-tuning. A live tooltip displays the exact timestamp and millisecond delta (`+45 ms` / `-30 ms`). Expanding creates a `keep` override; shrinking creates a `cut` override.
- **Select a Custom Range:** Hold **`Shift` + Drag** across any region on the waveform, then click **Cut Range** or **Keep Range** in the transport bar.
- **Zoom:** Scroll the mouse wheel over the waveform (zooms centered on your cursor, up to **80x**), or use the **Zoom In / Zoom Out** buttons and zoom slider (`1x` – `40x`).
- **Pan:** Scroll horizontally (`Shift+Wheel` / trackpad) or click and drag anywhere on the **minimap bar** directly beneath the waveform.

### Transport & Playback Modes
- **Play / Pause (`Space` or `K`)**, **Back / Forward 5s** (`←` / `→` or `J` / `L`), **Jump ±15s** (`Shift+←` / `Shift+→`), **Fine Nudge ±0.5s** (`Alt+←` / `Alt+→`), **Previous / Next Kept Segment** (`[` / `]`), and **Start / End** (`Home` / `End`).
- **Dual Timecode Display:** Shows both **Orig** (position on the original file) and **Trim** (recalculated timestamp on the trimmed output).
- **Preview Edited vs. Play Original (`P`):**
  - **Preview Edited** *(default)* — Skips seamlessly over every cut region in real time so you hear exactly what the exported file will sound like.
  - **Play Original** — Plays the uncut original recording straight through.
- **Speed Control (`,` / `.`):** Choose `0.5x`, `0.75x`, `1x`, `1.25x`, `1.5x`, `1.75x`, `2x`, or `2.5x`.
- **Volume (`↑` / `↓`) & Mute (`M`):** Adjust playback volume or click the speaker icon to mute/unmute.

---

## 8. Saving & Reopening Projects (`.ttrim`)

Save your work at any time via **Save (`Ctrl+S`)** or **File → Save Project (.ttrim)**.

A `.ttrim` file (gzip-compressed JSON) stores:
- Reference path to the original source media file
- All Silero VAD slider settings and `useTranscriptWordGaps` toggle
- All manual `Keep` / `Cut` overrides
- Cached Silero VAD probability array and waveform peaks
- Full OpenRouter transcript, speaker labels, and inline typo edits
- Project filler word list and transcription options

When you reopen a `.ttrim` file (**Open Project** / `Ctrl+Shift+O` / drag-and-drop), everything restores immediately **without re-running Silero VAD or calling OpenRouter again**, as long as the original media file is still at its source path.

---

## 9. Exporting Trimmed Audio & Transcripts

Click **Export** in the top bar (or press `Ctrl+E`) to open the Export dialog.

### Audio Export Options
- **Format:**
  - **MP3** (`libmp3lame`, lossy — widely compatible)
  - **WAV** (`pcm_s16le`, lossless PCM)
  - **M4A** (`aac` with `+faststart`, lossy)
  - **FLAC** (`flac`, lossless compressed)
  - **OGG** (`libvorbis`, lossy)
- **Bitrate** *(for MP3, M4A, OGG)*: `128`, `192` *(recommended)*, `256`, or `320` kbps.
- **Splice Crossfade:** Defaults to your current VAD panel setting (`0` – `120 ms`). Applies smooth triangular crossfades across every splice to eliminate clicks/pops.
- **Normalize Audio Loudness (EBU R128 / LUFS):** Optional FFmpeg `loudnorm` pass with selectable targets:
  - `-14 LUFS` (YouTube / Streaming)
  - `-16 LUFS` (Podcasts — Recommended)
  - `-19 LUFS` (Mono Speech)
  - `-23 LUFS` (Broadcast)

### Re-timed Transcript Exports
When a transcript is present, you can export matching transcript files alongside the audio (saved with the same base filename). All cut words are excluded, inline typo edits are applied, and every timestamp is recalculated to match the trimmed output duration (including crossfade overlap):
- **Plain Text (`.txt`):** Clean paragraphs broken on speaker changes or pauses > 2.0s.
- **SubRip Subtitles (`.srt`):** Automatically chunked cues (≤ 72 chars / ≤ 5.5s, respecting speaker changes, pauses > 0.9s, and sentence punctuation) with `[Speaker]` prefixes when diarized.
- **WebVTT (`.vtt`):** Standard `WEBVTT` cues with `<v Speaker>...</v>` voice tags when diarized.
- **Word-Timed JSON (`.json`):** Includes `model`, `language`, `diarized`, `trimmedDuration`, `keptIntervals`, full `text`, and `words` array with both trimmed (`start`/`end`) and original (`originalStart`/`originalEnd`) timestamps.

After export completes, click **Show in Explorer** to reveal the exported files directly in Windows Explorer.

---

## 10. Settings & Appearance

Open **Settings (`Ctrl+,`)** to configure:
- **OpenRouter API Key:** View current status (DPAPI-encrypted stored key, `OPENROUTER_API_KEY` env var, or not configured), save/clear your key, or test the connection.
- **Default Filler Words:** Comma-separated default list used for new projects.
- **Appearance:** Switch between **Dark Studio** (default) and **Light Theme** (also toggleable via the Sun/Moon icon in the top bar or **View → Toggle Theme**).
- **System Media Engines & Storage:** Displays the detected paths for `FFmpeg`, `FFprobe`, the local `Silero VAD v5 ONNX` engine, and the active storage mode (Standard vs. Portable) and data directory path for quick diagnostics.

---

## 11. Keyboard Shortcuts & Mouse Gestures

Press **`?`** or **`Ctrl+/`** (or click the **Keyboard** icon in the top bar, or choose **Help → Keyboard Shortcuts...**) at any time to open the **searchable Keyboard Shortcuts reference** inside the app. Type any action, description word, or key name (e.g. `back`, `zoom`, `mute`, `Ctrl+S`, `[`) to filter the list live.

### Keyboard Shortcuts

#### Navigation (Back & Forward)
| Shortcut | Action |
| --- | --- |
| `←` / `→` or `J` / `L` | Move backward / forward 5 seconds |
| `Shift+←` / `Shift+→` | Jump backward / forward 15 seconds |
| `Alt+←` / `Alt+→` | Fine nudge backward / forward 0.5 seconds |
| `[` / `]` | Jump to previous / next kept speech segment |
| `Home` / `End` | Jump to start / end of recording |

#### Playback
| Shortcut | Action |
| --- | --- |
| `Space` or `K` | Play / Pause audio |
| `P` | Toggle **Preview Edited** vs. **Play Original** |
| `,` / `.` *(or `<` / `>`)* | Decrease / increase playback speed (`0.5x`–`2.5x`) |
| `M` | Mute / Unmute audio |
| `↑` / `↓` | Volume up / down (±10%) |

#### Transcript & Editing
| Shortcut | Action |
| --- | --- |
| `Delete` / `Backspace` | Cut selected transcript words or Shift-dragged waveform range |
| `R` | Restore / Keep selected transcript words or waveform range |
| `F2` | Edit typo inline on the currently selected word |
| `Ctrl+Z` | Undo |
| `Ctrl+Y` or `Ctrl+Shift+Z` | Redo |
| `Ctrl+F` | Focus transcript search box |
| `D` | Show / Hide all cut words as strikethroughs (Clean & Side-by-Side views) |
| `F` | Toggle **Filler Words** drawer |
| `Esc` | Close open modal, clear selection, blur search, or close Fillers drawer |

#### Waveform & View
| Shortcut | Action |
| --- | --- |
| `+` (`=`) / `-` / `0` | Waveform Zoom In / Zoom Out / Reset Zoom (`1x`) |
| `V` | Toggle **Silero VAD curve** overlay |
| `Ctrl+1` | Switch to **Inline / Markup** transcript view |
| `Ctrl+2` | Switch to **Clean Edited** transcript view |
| `Ctrl+3` | Switch to **Side-by-Side Diff** transcript view |
| `Ctrl+Shift+L` | Toggle Light / Dark theme |

#### Files & Workflow
| Shortcut | Action |
| --- | --- |
| `Ctrl+O` | Open Audio / Video file |
| `Ctrl+Shift+O` | Open saved `.ttrim` project |
| `Ctrl+S` | Save `.ttrim` project |
| `Ctrl+T` | Start **Transcribe / Re-Transcribe** with OpenRouter |
| `Ctrl+E` | Open Export modal |
| `Ctrl+,` | Open Settings modal |
| `?` or `Ctrl+/` | Open searchable **Keyboard Shortcuts** reference |

### Mouse Gestures

| Where | Gesture | Action |
| --- | --- | --- |
| **Waveform** | Click | Seek playhead to clicked time |
| **Waveform** | Drag green segment edge | Fine-tune cut boundary (millisecond precision) |
| **Waveform** | `Shift` + Drag | Select custom time range to Cut or Keep |
| **Waveform** | Mouse Wheel | Zoom in / out around cursor (up to 80x) |
| **Minimap** | Click or Drag | Pan the zoomed waveform viewport |
| **Transcript Word** | Click | Seek playhead to word start & select word |
| **Transcript Word** | Drag or `Shift` + Click | Select contiguous range of words |
| **Transcript Word** | `Alt` + Click *(cut word)* | Immediately restore (keep) that cut word |
| **Transcript Word** | Double-click | Edit word spelling inline (`Enter` save, `Esc` cancel) |
| **Silence Chip** | Click | Toggle pause between Cut and Kept |

---

## 12. Troubleshooting

### "ffmpeg not found" or "ffprobe not found"
- Open **Settings (`Ctrl+,`)** and check **System Media Engines** at the bottom.
- Install FFmpeg on Windows (e.g., `winget install Gyan.FFmpeg`, `choco install ffmpeg`, or `scoop install ffmpeg`) and restart Transcript Trimmer so it picks up the updated `PATH`.

### "No OpenRouter API key found" or HTTP 401/402 errors
- Verify your OpenRouter API key in **Settings** and click **Test**.
- Make sure your OpenRouter account has available credits for the selected STT model.

### Model catalog shows a warning banner ("showing built-in defaults")
- The live endpoint `GET /api/v1/audio/transcriptions/models` could not be reached or returned an error. Built-in STT models remain selectable, and you can click the **Refresh** button once connectivity returns.

### "Segment-level timestamps only" warning banner
- Some OpenRouter STT providers only return segment-level timestamps instead of per-word timings. Transcript Trimmer proportionally estimates word start/end times so editing still works, but for frame-accurate word cuts switch to a model badged `[Words]` (such as `openai/whisper-large-v3-turbo` or `deepgram/nova-3`).

### Reopening a `.ttrim` project fails to find the source media
- `.ttrim` files reference the original audio/video file by path (`sourceFilePath`) rather than embedding the raw audio. Ensure the original media file has not been moved or renamed.
