# Transcription Models, Workflows & Privacy Guide

This educational guide explains how **OpenRouter Speech-to-Text** works inside Transcript Trimmer, how to pick the best model for your recording, step-by-step workflow recipes for real-world scenarios, and exactly what stays local on your computer versus what goes to the cloud.

*(For a quick reference of menus and UI controls, see the functional [User Guide](../USER_GUIDE.md).)*

---

## Table of Contents

1. [How Speech-to-Text Timestamps Work (`[Words]` vs. `[Segment-only]`)](#1-how-speech-to-text-timestamps-work-words-vs-segment-only)
2. [Choosing an OpenRouter STT Model](#2-choosing-an-openrouter-stt-model)
3. [Language Hints, Diarization & Silence-Boundary Chunking](#3-language-hints-diarization--silence-boundary-chunking)
4. [Real-World Workflow Cookbook](#4-real-world-workflow-cookbook)
5. [Privacy, Security & Cost Transparency](#5-privacy-security--cost-transparency)

---

## 1. How Speech-to-Text Timestamps Work (`[Words]` vs. `[Segment-only]`)

When you select a sentence in the transcript and press `Delete`, Transcript Trimmer has to know the exact start and end timestamps (in seconds) of those words on the audio timeline.

OpenRouter STT models return timestamps in one of two ways:

1. **Word-Level Timestamps (`[Words]` badge — Recommended):**
   - The transcription model aligns **every individual word** to the audio (`"hello": 1.12s–1.44s`, `"world": 1.48s–1.90s`).
   - Cutting a single filler word (`"um"`), clicking a word to seek, karaoke follow-along, and **Transcript Word-Gap Trimming** are all frame-accurate.
2. **Segment-Level Timestamps (`[Segment-only]` badge — Fallback):**
   - Some models only return sentence/phrase timestamps (`"Hello world, welcome back": 1.12s–3.40s`).
   - Rather than failing, Transcript Trimmer displays a yellow warning banner and **proportionally estimates** each word's duration across the segment based on character length.
   - This is fine for reading transcripts or cutting whole sentences, but single-word cuts may land slightly off-beat (you can always fine-tune them by dragging the green edge handles on the waveform).

---

## 2. Choosing an OpenRouter STT Model

Transcript Trimmer pulls the live catalog directly from OpenRouter (`GET /api/v1/audio/transcriptions/models`) and sorts `[Words]`-capable models to the top. Here is how the most common model families compare:

| Model Family | Strengths | Best For |
| --- | --- | --- |
| **OpenAI Whisper Large v3 Turbo** *(default)* | Very fast, strong accuracy, reliable word-level timestamps, low cost. | Everyday editing, YouTube videos, voice memos, tutorials. |
| **OpenAI Whisper Large v3** | Higher accuracy on heavy accents, technical jargon, and non-English languages (slightly slower than Turbo). | Multilingual recordings, technical lectures, accented speech. |
| **Deepgram Nova 3 / Nova 2** | Ultra-low latency, crisp word timestamps, native **Speaker Diarization** (`[Diarize]`). | Multi-speaker interviews, podcasts, meetings where you want automatic speaker labels. |
| **Mistral Voxtral Mini** | Fast transcription with timestamp and diarization support. | Lightweight alternative for conversational audio and multi-speaker clips. |

> **Tip:** Check the tags right inside the model dropdown (`[Words · Diarize · $0.00xx/min]`) to compare capabilities and cost before clicking **Transcribe with OpenRouter**.

---

## 3. Language Hints, Diarization & Silence-Boundary Chunking

### Why Setting a Language Hint Helps
By default, **Language** is set to `Auto-detect`. While convenient, auto-detection can occasionally misclassify short clips, heavy accents, or recordings with background noise — causing weird hallucinations or wrong spelling.
- If you know the recording is entirely in English (or Spanish, Japanese, etc.), selecting that language explicitly improves recognition accuracy and speeds up inference.

### How Speaker Diarization Works (and Its Limits)
Checking **Diarize** asks the STT provider to label who is speaking (`Speaker 1`, `Speaker 2`, etc.). When returned by a `[Diarize]` model:
- Speaker tags appear automatically as paragraph breaks in the transcript.
- Exported `.txt` files prefix paragraphs with `Speaker 1: ...`.
- Exported `.srt` files prefix cues with `[Speaker 1] ...`, and `.vtt` files use standard `<v Speaker 1>...</v>` voice tags.

**Practical limits of diarization:**
- **Overlapping speech (crosstalk):** When two people talk at the exact same time on a single mixed track, diarization models may assign both voices to one speaker.
- **Chunk boundaries on long files:** On multi-chunk recordings (> ~7 minutes), speaker IDs are assigned independently per chunk by the provider, so `Speaker 1` and `Speaker 2` can occasionally swap labels across a chunk boundary on very long files.

### Why Smart Silence-Boundary Chunking Matters
Cloud STT APIs typically enforce upload size limits (~25 MB) and request timeouts (~60–90 seconds). A naive splitter that chops a 1-hour file every 6 minutes on the dot would slice right through the middle of spoken words.

Transcript Trimmer avoids that by using your already-computed **Silero VAD** curve:
1. Every ~6 minutes (`360s`), it searches a `±45s` window around the target boundary.
2. It finds the quietest ~220 ms pause (lowest average Silero speech probability) in that window.
3. It encodes each chunk to a compact `16 kHz` mono `64 kbps` MP3 (~2.8 MB per 6 minutes), uploads sequentially, and offsets every returned timestamp cleanly back onto the original timeline.

---

## 4. Real-World Workflow Cookbook

### Recipe 1: Tight YouTube / Tutorial Jump-Cut Edit
*Goal: High-energy, zero dead air, clean filler-free delivery, ready for YouTube with captions.*
1. Drop your raw video or audio file into Transcript Trimmer.
2. In the left sidebar, select the **Tight / Jump-Cut** preset (`Min Silence: 250 ms`, `Pre/Post Pad: 60/80 ms`, `Crossfade: 12 ms`).
3. Click **Transcribe with OpenRouter** using `openai/whisper-large-v3-turbo` with your language selected.
4. Click **Fillers** → **Cut All Fillers** to strip out *"um"* and *"uh"* in one click.
5. Scan the **Inline / Markup** view (`Ctrl+1`), drag-select retakes or stumbles, and press `Delete`.
6. Enable **Preview Edited**, play at `1.25x` or `1.5x` to review flow, and double-click any misheard brand/technical words to fix caption spelling.
7. Press `Ctrl+E` (**Export**): choose **WAV** (for your video editor) or **MP3 192k**, enable **Normalize Audio Loudness → `-14 LUFS`**, and check **SubRip Subtitles (`.srt`)**.

### Recipe 2: Relaxed Two-Person Podcast Polish
*Goal: Natural conversational rhythm, speaker labels, broadcast-ready podcast loudness, show-notes transcript.*
1. Import the podcast audio.
2. Select the **Podcast / Relaxed** preset (`Min Silence: 900 ms`, `Pre/Post Pad: 200/250 ms`, `Merge Gap: 250 ms`, `Crossfade: 20 ms`) so natural conversational pauses aren't stripped away.
3. Choose a `[Words · Diarize]` model (such as `deepgram/nova-3`), check **Diarize**, and transcribe.
4. Switch to **Side-by-Side Diff (`Ctrl+3`)** while editing out tangents or awkward restarts so you can compare original vs. trimmed flow.
5. Save your `.ttrim` project (`Ctrl+S`) in case you want to tweak edits later.
6. Export as **MP3 192 kbps** (or **M4A 192 kbps**), enable **Normalize Audio Loudness → `-16 LUFS`** (or `-19 LUFS` for mono), and check **Plain Text (`.txt`)** + **WebVTT (`.vtt`)**.

### Recipe 3: Rescuing a Noisy Room Recording
*Goal: Remove pauses even when AC hum, street traffic, or background chatter confuses acoustic VAD.*
1. Import the recording and turn on the **VAD Curve** overlay on the waveform so you can see where background noise sits relative to the green/amber threshold lines.
2. Start with the **Aggressive Noise Rejection** preset (`Start: 68%`, `End: 50%`, `Min Speech: 250 ms`).
3. Transcribe the file using a `[Words]` model (Whisper Large v3 handles noisy speech well).
4. Check **Also trim transcript word gaps** in the left sidebar — now any pause between transcribed words longer than `Min Silence` is trimmed even if room noise kept Silero VAD above `50%`.
5. Zoom into tricky transitions on the waveform (mouse wheel) and drag any green segment edges to fine-tune by milliseconds, or `Shift+Drag` any loud noise burst and click **Cut Range**.

### Recipe 4: 100% Offline, Free Silence Trimming (No API Key)
*Goal: Rapidly strip dead air from lectures, voice memos, or recordings with zero cloud calls or API cost.*
1. Skip Settings/API key completely — just drop your audio or video file into Transcript Trimmer.
2. Silero VAD v5 runs locally on your CPU in seconds.
3. Tune the VAD sliders while listening in **Preview Edited** mode.
4. Use **Waveform Edge Dragging** and **`Shift+Drag` → Cut Range / Keep Range** for any manual refinements.
5. Export directly to WAV, FLAC, MP3, M4A, or OGG with crossfades and LUFS normalization.

---

## 5. Privacy, Security & Cost Transparency

### What Stays Local vs. What Goes to OpenRouter

| Operation | Where It Runs | Network / Data Sent |
| --- | --- | --- |
| Importing audio/video & `ffprobe` inspection | **100% Local** | None |
| Waveform generation & playback (`ttrim-media://`) | **100% Local** | None |
| Silero VAD v5 neural speech detection | **100% Local** (ONNX CPU) | None |
| Tuning sliders, waveform edits, `.ttrim` project saves | **100% Local** | None |
| Final FFmpeg audio export & subtitle generation | **100% Local** | None |
| OpenRouter API key storage | **100% Local** (encrypted with Windows DPAPI) | Sent only as `Authorization: Bearer` header to `openrouter.ai` |
| Fetching STT model list | Cloud (`openrouter.ai`) | `GET /api/v1/audio/transcriptions/models` (no audio sent) |
| Clicking **Transcribe with OpenRouter** | Cloud (`openrouter.ai` → selected STT provider) | Compressed 16 kHz mono 64 kbps MP3 chunks of your audio + model/language/diarize options |

### Managing Transcription Costs
- **You only pay when you click Transcribe.** Moving VAD sliders, cutting/restoring words, editing typos, previewing audio, and exporting all happen locally for free.
- **Save `.ttrim` projects (`Ctrl+S`):** Because `.ttrim` caches the full OpenRouter transcript, Silero VAD probabilities, and waveform peaks, reopening a project next week costs **$0** and requires **zero** re-transcription.
- **Check pricing before running:** Models in the dropdown display per-minute pricing when published by OpenRouter (for typical Whisper/Deepgram models, transcribing an entire 1-hour recording usually costs only a few cents to a few dimes).
