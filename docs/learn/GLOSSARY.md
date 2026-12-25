# Glossary of Audio, VAD & AI Terms

A plain-English reference for the technical terms you will encounter while using and personalizing **Transcript Trimmer**.

---

## Audio & Signal Processing

**Bitrate (`kbps`)**
: The amount of data stored per second of compressed (lossy) audio, measured in kilobits per second. Higher bitrates preserve more detail at the cost of larger files. For spoken word, `128–192 kbps` is generally transparent.

**Crossfade (`Splice Crossfade`)**
: A brief, smooth volume transition where the outgoing clip fades out while the incoming clip fades in simultaneously. Transcript Trimmer uses a triangular crossfade (default `15 ms`) to prevent harsh clicks or pops at cut boundaries.

**dBFS / dBTP (Decibels Full Scale / True Peak)**
: Measures digital audio amplitude relative to the maximum possible level (`0 dBFS`). Exceeding `0 dBTP` (True Peak) causes digital clipping/distortion, especially after MP3/AAC encoding — which is why Transcript Trimmer's loudness normalizer enforces a `-1.5 dBTP` safety ceiling.

**FFmpeg / FFprobe**
: Open-source command-line media engines used locally by Transcript Trimmer. `ffprobe` inspects file metadata (duration, codec, sample rate); `ffmpeg` decodes audio for Silero VAD, extracts audio from video files, slices chunks for transcription, and renders final exported audio with crossfades and loudness normalization.

**Lossless vs. Lossy Audio**
: **Lossless** formats (`WAV`, `FLAC`) preserve 100% of the original audio waveform without throwing away data (ideal for editing or archiving). **Lossy** formats (`MP3`, `M4A/AAC`, `OGG`) remove subtle frequencies humans barely hear to create much smaller files (ideal for publishing and sharing).

**LUFS & EBU R128 (`Loudness Normalization`)**
: *Loudness Units relative to Full Scale* — a broadcast standard (EBU R128) for measuring **perceived human loudness** rather than raw peak volume. Common targets: `-14 LUFS` (YouTube/streaming), `-16 LUFS` (podcasts), `-19 LUFS` (mono speech), and `-23 LUFS` (broadcast TV/radio).

**Non-Destructive Editing**
: Editing that never alters your original source file. Transcript Trimmer stores your VAD parameters and manual Cut/Keep overrides as lightweight metadata and computes the trimmed result live, so you can undo, restore, or adjust anything at any time before exporting.

**PCM (`Pulse-Code Modulation`)**
: Uncompressed raw digital audio samples representing the exact waveform amplitude over time. Transcript Trimmer decodes files to `16 kHz` mono 32-bit float PCM in memory to feed Silero VAD and compute waveform peaks.

**Sample Rate (`Hz` / `kHz`)**
: How many times per second an audio wave is measured. Music/video typically uses `44.1 kHz` or `48 kHz`; neural speech models like Silero VAD and Whisper operate at `16 kHz`, which captures all frequencies needed for human speech intelligibility.

**Zero-Crossing Discontinuity**
: An abrupt vertical jump in waveform amplitude created when two audio clips are joined without matching levels — heard by the human ear as an audible click or pop. Eliminated by applying a short **Crossfade**.

---

## Voice Activity Detection (VAD)

**Hysteresis**
: Using two thresholds — a higher **Speech Start Threshold** to turn speech detection *on*, and a lower **Speech End Threshold** to turn it *off*. Hysteresis prevents rapid chattering on/off during brief volume dips between syllables and protects soft word endings.

**ONNX (`Open Neural Network Exchange`)**
: An open, cross-platform format for running trained AI models locally. Transcript Trimmer bundles `silero_vad.onnx` (~2.2 MB) and executes it offline via `onnxruntime-node` on a background CPU worker thread.

**Pre-Speech Pad / Post-Speech Pad**
: Milliseconds of audio intentionally preserved immediately before a detected speech segment starts (protecting quiet opening consonants like *p, t, k, s*) and immediately after it ends (preserving natural syllable decay and room tone).

**Silero VAD (Voice Activity Detection)**
: A neural network specifically trained to distinguish human speech from silence, background hum, clicks, music, and non-speech noises. Unlike a simple volume gate, it outputs a speech probability (`0%–100%`) for every 32 ms frame.

---

## Transcription & Subtitles

**Forced / Word-Level Alignment (`[Words]`)**
: Timestamps attached to every single spoken word (`start` and `end` in seconds), enabling accurate text-selection cuts, karaoke highlighting, and word-gap pause trimming.

**Segment-Level Estimation (`[Segment-only]`)**
: A fallback used when an STT provider only returns timestamps for whole sentences/phrases. Transcript Trimmer proportionally estimates each word's timestamps by character length so interactive editing still works.

**Speaker Diarization (`Diarize`)**
: The process of identifying *"who spoke when"* in an audio recording and tagging words/segments with speaker labels (`Speaker 1`, `Speaker 2`, etc.).

**SRT (SubRip) vs. VTT (WebVTT)**
: The two most widely used plain-text subtitle formats. **SRT** uses comma-separated milliseconds (`00:01:02,500`) and `[Speaker]` text prefixes; **WebVTT** starts with `WEBVTT`, uses period-separated milliseconds (`00:01:02.500`), and supports native `<v Speaker>...</v>` voice tags for web players.

**STT (`Speech-to-Text`)**
: AI models that convert spoken audio into written text and timestamps (e.g., OpenAI Whisper, Deepgram Nova, Mistral Voxtral), accessed in Transcript Trimmer via OpenRouter.

---

## Application & Security

**DPAPI (`Windows Data Protection API`)**
: Windows' built-in OS-level encryption tied to your Windows user account. Transcript Trimmer uses Electron's `safeStorage` (backed by DPAPI) to encrypt your OpenRouter API key before saving it locally.

**`.ttrim` Project File**
: Transcript Trimmer's gzip-compressed JSON project format. It saves a link to your original audio file plus your VAD settings, manual overrides, cached Silero VAD probabilities, waveform peaks, transcript, and typo edits — letting you resume work instantly without re-analyzing or re-transcribing.
