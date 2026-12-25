# Personalization & Audio-Tuning Guide (How & Why It Works)

This educational guide explains the **science and audio-engineering principles** behind Transcript Trimmer's personalization and trimming settings. Instead of guessing what a slider does, you will learn *why* each control exists, *how* the controls interact, and *how to personalize* them for your voice, microphone, room, and editing style.

*(For a step-by-step UI reference of buttons and shortcuts, see the functional [User Guide](../USER_GUIDE.md).)*

---

## Table of Contents

1. [Neural VAD vs. Traditional Volume Gates](#1-neural-vad-vs-traditional-volume-gates)
2. [Understanding Hysteresis (Start vs. End Thresholds)](#2-understanding-hysteresis-start-vs-end-thresholds)
3. [The 4-Stage Timing Pipeline (Detect → Filter → Pad → Merge)](#3-the-4-stage-timing-pipeline-detect--filter--pad--merge)
4. [Min Silence vs. Merge Gap: What's the Difference?](#4-min-silence-vs-merge-gap-whats-the-difference)
5. [Transcript Word-Gap Trimming (Hybrid Safety Net)](#5-transcript-word-gap-trimming-hybrid-safety-net)
6. [How the Non-Destructive Override Stack Works](#6-how-the-non-destructive-override-stack-works)
7. [Splice Crossfades: Why Raw Cuts Click and How Fades Fix Them](#7-splice-crossfades-why-raw-cuts-click-and-how-fades-fix-them)
8. [Loudness Normalization (EBU R128 / LUFS) Explained](#8-loudness-normalization-ebu-r128--lufs-explained)
9. [Audio Export Formats & Bitrates Explained](#9-audio-export-formats--bitrates-explained)
10. [Personalizing Presets, Filler Words & Themes](#10-personalizing-presets-filler-words--themes)
11. [Symptom → Cause → Fix Cheat Sheet](#11-symptom--cause--fix-cheat-sheet)

---

## 1. Neural VAD vs. Traditional Volume Gates

Classic silence removers use a **volume (dB) noise gate**: anything louder than `-35 dB` is kept; anything quieter is cut. That works in a soundproof studio, but breaks down on real-world recordings:
- A **loud mechanical keyboard click, mouse tap, cough, or desk bump** crosses the dB threshold and gets kept.
- A **quiet trailing word or soft breathy consonant** falls below the dB threshold and gets chopped off.

Transcript Trimmer uses **Silero VAD v5**, a compact neural network that runs locally on your CPU. When you import a file, Transcript Trimmer converts the audio to 16 kHz mono and steps through it in **32 ms frames** (carrying a 64-sample rolling context window and internal recurrent memory). For every 32 ms slice, Silero outputs a **speech probability from `0%` to `100%`** — answering *"Does this sound like human speech?"* rather than *"Is this loud?"*

**Why this matters for you:**
- Quiet, natural speech stays intact even if you lean back from the microphone.
- Loud non-speech transients (chair squeaks, fan hum, keyboard clicks) usually score low speech probability and get removed automatically.
- Because all frame probabilities are pre-computed once on import, moving any slider simply re-evaluates math over that array in under 2 milliseconds — giving you instant visual and audio feedback.

---

## 2. Understanding Hysteresis (Start vs. End Thresholds)

You might wonder why Transcript Trimmer has **two** speech probability sliders — **Speech Start Threshold** (default `50%`) and **Speech End Threshold** (default `35%`) — instead of just one.

That two-threshold design is called **hysteresis** (the same principle a home thermostat uses so your heater doesn't rapidly click on and off at `70.0°F`).

```text
Probability
100% |             .--"""--.
     |            /         \     .-.
 50% |-----------/-----------\---/---\-----------  <-- Speech Start Threshold (opens speech)
     |          /             \_/     \
 35% |---------/-----------------------\---------  <-- Speech End Threshold (closes speech)
     |        /                         \
  0% |_______/                           \_______
             ^                           ^
         Speech starts               Speech ends
         (crosses 50%)               (stays < 35% for Min Silence)
```

- **Opening a segment (`Start Threshold`):** Speech probability must climb **above the higher threshold** (e.g., `50%`) to start keeping audio. This prevents random background bumps that briefly reach `38%` from falsely triggering a speech segment.
- **Keeping a segment open (`End Threshold`):** Once you are already speaking, probability often dips briefly between syllables or during soft fricatives (*s, f, sh, th*). Because the detector only closes speech when probability drops **below the lower threshold** (e.g., `35%`), your sentence stays continuous instead of fluttering on and off.

### How to Personalize These Two Sliders
- **Soft-spoken voice or distant mic:** Lower **Start** to `35%–45%` and **End** to `20%–30%`.
- **Noisy room / background chatter:** Raise **Start** to `60%–75%` and **End** to `45%–55%` (similar to the *Aggressive Noise Rejection* preset).
- **Soft word endings getting clipped:** Keep **Start** where it is, and widen the hysteresis gap by lowering **End** by `10%–15%`.

---

## 3. The 4-Stage Timing Pipeline (`Detect → Filter → Pad → Merge`)

Every time you move a slider, Transcript Trimmer runs a deterministic 4-stage pipeline over the Silero VAD curve:

```mermaid
flowchart LR
    A["1. Detect\n(Start/End Thresholds\n+ Min Silence)"] --> B["2. Filter\n(Drop bursts <\nMin Speech)"]
    B --> C["3. Pad\n(Expand by Pre-Pad\n& Post-Pad)"]
    C --> D["4. Merge\n(Join gaps <=\nMerge Gap)"]
```

Here is what each stage protects and why it matters:

### Stage 1 — Detect (`Start Threshold`, `End Threshold`, `Min Silence to Trim`)
When speech probability drops below `End Threshold`, the engine starts a silence timer.
- If probability rises back above `End Threshold` **before** `Min Silence to Trim` elapses, the pause is treated as a natural intra-sentence breath and **is not cut**.
- Only when silence lasts at least `Min Silence to Trim` does the speech segment close — and it closes at the moment silence *began* (not after waiting through the silence).

### Stage 2 — Filter (`Min Speech Duration`)
Any raw speech burst shorter than `Min Speech Duration` (default `180 ms`) is discarded.
- **Why it matters:** A sharp cough, throat clear, lip smack, or single loud keystroke might briefly fool Silero into >`50%` probability for `60–120 ms`. Setting `Min Speech Duration` to `150–250 ms` strips these micro-artifacts out automatically.
- **Watch out:** If you set it too high (`> 400 ms`), short single-word answers like *"Yes"*, *"No"*, or *"Right"* may get dropped.

### Stage 3 — Pad (`Pre-Speech Pad` & `Post-Speech Pad`)
Once valid speech bursts survive filtering, each segment is expanded outward:
- **Pre-Speech Pad** (default `120 ms`): Adds breathing room *before* speech onset. Human words often begin with quiet unvoiced plosives or aspirated consonants (*p, t, k, s, h*) before vocal-cord vibration triggers peak VAD probability. Without pre-padding, *"time"* can sound like *"ime"*.
- **Post-Speech Pad** (default `150 ms`): Adds room *after* speech ends so trailing consonants, natural room reverb, and vocal decay finish smoothly instead of cutting off abruptly like a walkie-talkie.

### Stage 4 — Merge (`Merge Gap Threshold`)
After padding expands neighboring segments toward each other, any remaining gap smaller than `Merge Gap Threshold` (default `150 ms`) is bridged into a single continuous clip.
- **Why it matters:** Removing an ultra-short `80 ms` sliver of silence rarely saves meaningful time, yet introduces an extra splice jump-cut that can make pacing feel jittery.

---

## 4. Min Silence vs. Merge Gap: What's the Difference?

This is the most common source of confusion when tuning VAD controls. Look at how a **600 ms raw pause** behaves under the default *Natural Conversation* settings (`Min Silence = 500 ms`, `Pre-Pad = 120 ms`, `Post-Pad = 150 ms`, `Merge Gap = 150 ms`):

```text
Raw VAD detections:   [=== Word A ===] <-------- 600 ms silence --------> [=== Word B ===]

1. Min Silence check: 600 ms >= 500 ms  --> Pause qualifies to be split!
2. Apply Padding:     [=== Word A ===|150ms] <--- 330 ms left ---> [120ms|=== Word B ===]
3. Merge Gap check:   330 ms > 150 ms   --> Cut survives! (330 ms removed, 270 ms pause kept)
```

Now look at a **520 ms raw pause** with the same settings:
1. `520 ms >= 500 ms` → Qualifies at Stage 1.
2. After `150 ms` Post-Pad + `120 ms` Pre-Pad (`270 ms` total padding), only `250 ms` remains.
3. Because `250 ms > 150 ms`, it stays cut.

Now suppose the raw pause was **505 ms** and you raised `Pre-Pad = 200 ms`, `Post-Pad = 200 ms`:
1. `505 ms >= 500 ms` → Qualifies at Stage 1.
2. After `400 ms` total padding, only `105 ms` remains.
3. Because `105 ms <= 150 ms` (`Merge Gap`), Stage 4 **merges** them back together so you don't get a jarring micro-cut!

**Rule of thumb:**
- Use **Min Silence to Trim** to decide *how long a pause must be before you want to shorten it*.
- Use **Pre/Post Pad** to decide *how much natural pause remains* around every cut (a cut pause shrinks down to roughly `Post-Pad + Pre-Pad`).
- Use **Merge Gap** to prevent tiny leftover slivers from creating choppy micro-edits.

---

## 5. Transcript Word-Gap Trimming (Hybrid Safety Net)

Sometimes an environment is so noisy (air conditioner roar, café chatter, background music) that Silero VAD stays above the threshold even when *you* stop talking.

Enabling **Also trim transcript word gaps** turns on a second pass after VAD:
- It measures the exact silence between every consecutive pair of transcribed words (`word[i+1].start - word[i].end`), plus leading/trailing silence.
- Whenever a gap exceeds **Min Silence to Trim**, it cuts the inner pause while still respecting your **Pre-Speech Pad** and **Post-Speech Pad**.

**When to turn it ON:** Noisy recordings, tight jump-cut videos (enabled by default in the *Tight / Jump-Cut* preset), or recordings with music beds where neural VAD alone is too conservative.
**When to keep it OFF:** Clean recordings where you want pure acoustic speech detection, or when using a `[Segment-only]` STT model whose word timings are estimated rather than exact.

---

## 6. How the Non-Destructive Override Stack Works

Nothing in Transcript Trimmer permanently destroys your original audio until you click **Export**. Instead, the final timeline is always calculated live from three stacked layers:

```mermaid
flowchart TD
    L1["Layer 1: Base Silero VAD Kept Intervals\n(Recomputed live from sliders)"]
    L2["Layer 2: Transcript Word-Gap Cuts\n(Optional subtract pass)"]
    L3["Layer 3: Chronological Manual Overrides\n(Word cuts, Alt+Click keeps, gap chips,\nwaveform edge drags, Shift+Drag ranges)"]
    OUT["Final Kept Timeline\n(Drives Waveform, Transcript, Playback & Export)"]

    L1 --> L2 --> L3 --> OUT
```

**Why this matters:**
- You can **manually cut a bad take in the transcript**, then later adjust your VAD sliders to tighten pauses across the rest of the recording — and your manual cut **will never be accidentally undone**, because Layer 3 always replays on top of Layers 1 and 2.
- Conversely, if VAD accidentally cuts a quiet laugh you want to keep, restoring it (`Alt+Click` a word, clicking a silence chip, or dragging a waveform edge) adds a `keep` override in Layer 3 that protects it permanently.

---

## 7. Splice Crossfades: Why Raw Cuts Click and How Fades Fix Them

Digital audio is a continuous wave oscillating rapidly above and below zero. If you slice out a pause and butt two segments directly together, Segment A might end at amplitude `+0.35` while Segment B begins at `-0.28`:

```text
Hard splice (clicks!):     .../\   |   \/...   <-- Instant vertical jump = audible pop!
Crossfaded splice (smooth): .../\  X  /\...    <-- 15 ms triangular fade blends smoothly
```

That instantaneous jump creates a broadband high-frequency impulse your ears hear as a sharp **click or pop**.

- **Splice Crossfade** (default `15 ms`) overlaps Segment A's tail and Segment B's head using a **triangular crossfade** (`acrossfade=d=...:c1=tri:c2=tri` in FFmpeg), ramping A down while ramping B up over a few milliseconds.
- **Safety cap:** Transcript Trimmer automatically caps any splice's crossfade at **40% of the shorter neighboring clip**, so ultra-short surviving clips never cause audio artifacts or FFmpeg filter errors.
- **How to personalize:**
  - `10–15 ms` is ideal for crisp speech edits (virtually inaudible transition, zero clicks).
  - `20–35 ms` helps smooth noticeable room-tone changes in reverberant rooms.
  - `> 60 ms` can make adjacent words slightly bleed into each other — usually only desirable for soft ambient transitions.
  - `0 ms` disables crossfading (pure concatenation) if you want zero overlap.

---

## 8. Loudness Normalization (EBU R128 / LUFS) Explained

Many beginners confuse **peak normalization** (making the loudest single millisecond hit `0 dBFS`) with **loudness normalization** (**LUFS** — *Loudness Units relative to Full Scale*, defined by the EBU R128 broadcast standard).

- **Peak volume** is fooled by a single clap or plosive *P* sound — leaving the rest of your voice whisper-quiet.
- **LUFS** measures *perceived human loudness* integrated over the entire recording, weighting frequencies the way the human ear actually hears them.

When you check **Normalize Audio Loudness** in the Export dialog, FFmpeg runs its `loudnorm` filter targeting your chosen LUFS level with a **True Peak ceiling of `-1.5 dBTP`** (leaving safe headroom so lossy MP3/AAC encoding doesn't distort/clip).

| Target | Best For | Why This Level? |
| --- | --- | --- |
| **`-14 LUFS`** | YouTube, Spotify, TikTok, modern web video | Matches YouTube's loudness standard so your video isn't noticeably quieter than other channels or turned down by the platform. |
| **`-16 LUFS`** *(Recommended)* | Stereo podcasts, Apple Podcasts, general speech | The widely adopted podcast industry standard — loud and clear on phone speakers and headphones without sounding fatiguing. |
| **`-19 LUFS`** | Mono speech podcasts, voiceovers | Mono audio summed into both ears sounds ~3 dB louder than stereo; `-19 LUFS` matches stereo `-16 LUFS` in perceived loudness. |
| **`-23 LUFS`** | European TV / radio broadcast & archival masters | Official EBU R128 broadcast standard with wide dynamic range. |

---

## 9. Audio Export Formats & Bitrates Explained

| Format | Compression | Best Use Case |
| --- | --- | --- |
| **WAV** (`pcm_s16le`) | Lossless (uncompressed) | Bringing trimmed audio into a video editor (Premiere, DaVinci Resolve) or DAW (Audacity, Reaper) for further mixing without generation loss. Large files (~10 MB/min stereo). |
| **FLAC** | Lossless (compressed) | Archival master copies — bit-for-bit identical to WAV at roughly half the file size. |
| **MP3** (`libmp3lame`) | Lossy | Universal compatibility across podcast hosts, browsers, and older players. |
| **M4A** (`aac`, `+faststart`) | Lossy | Higher efficiency than MP3 at the same bitrate; great for Apple ecosystems and web streaming (`+faststart` lets players start immediately without downloading the whole file). |
| **OGG** (`libvorbis`) | Lossy | Open-source web/game audio workflows. |

### Choosing a Bitrate (for MP3, M4A, OGG)
- **`128 kbps`**: Very compact; completely fine for mono/spoken-word voice memos and podcasts where file size matters.
- **`192 kbps` *(Recommended)***: Virtually transparent for speech and stereo podcasts with music intros, while keeping files small.
- **`256–320 kbps`**: Maximum lossy quality; useful if your recording contains high-fidelity music or you plan to re-encode it later on another platform.

---

## 10. Personalizing Presets, Filler Words & Themes

### Building Your Own Preset Library
Everyone's voice, microphone, and content style is different. Rather than retuning sliders on every project:
1. Load a typical recording from your usual mic and room.
2. Start from the closest built-in preset (*Natural Conversation*, *Tight / Jump-Cut*, *Podcast / Relaxed*, or *Aggressive Noise Rejection*).
3. Turn on **Preview Edited** and listen while nudging **Start/End Threshold**, **Min Silence**, and **Pre/Post Pad** until the cadence sounds like *you* at your best.
4. Click the **Save** icon next to the preset dropdown and name it after the setup (e.g., `"Shure SM7B - YouTube"` or `"Laptop Mic - Voice Notes"`). It persists across restarts in your local settings.

### Curating Your Personal Filler Word List
Default fillers (`um, uh, er, ah, hmm, hm, mm, uhh, umm`) are safe to bulk-cut because they almost never carry grammatical meaning.

You can customize **Default Filler Words** in **Settings (`Ctrl+,`)** (for all future projects) or per-project in the **Fillers** drawer:
- **Safe additions:** Personal hesitation sounds like `uhm`, `erm`, `mhm`, `huh`.
- **Be careful with real words:** Many speakers overuse words like `"like"`, `"actually"`, `"basically"`, `"literally"`, `"right"`, or `"so"`. If you add those to your filler list, use **Highlight** to spot them visually — and **review before clicking Cut All Fillers**, or use **Search (`Ctrl+F`)** to inspect matches before cutting, so you don't accidentally delete *"I like this tool"*!

### Theme & Workspace Comfort
Switch between **Dark Studio** (easier on the eyes during long editing sessions and makes green/rose/cyan waveform overlays pop) and **Light Theme** (crisp contrast in bright rooms) via the top-bar Sun/Moon toggle or **Settings (`Ctrl+,`)**.

---

## 11. Symptom → Cause → Fix Cheat Sheet

| What You Hear / See | Likely Cause | How to Fix It |
| --- | --- | --- |
| First letters of words sound clipped (*"time"* → *"ime"*) | Speech onset starts slightly before VAD crosses Start Threshold | Increase **Pre-Speech Pad** (`120 → 180 ms`) or lower **Speech Start Threshold** by `5%–10%`. |
| Soft word endings (*s, t, d*) get cut off early | Probability drops below End Threshold before consonant finishes | Lower **Speech End Threshold** relative to Start, and/or increase **Post-Speech Pad** (`150 → 220 ms`). |
| Pacing feels robotic, rushed, or breathless | Pauses are trimmed too tightly | Increase **Min Silence to Trim** (`500 → 750+ ms`), **Post-Speech Pad**, and **Merge Gap**. |
| Audible clicks or pops at cut boundaries | Hard waveform jump or crossfade too short | Increase **Splice Crossfade** to `15–25 ms`. |
| Keyboard taps, mouse clicks, or coughs stay in | Short loud non-speech spikes briefly score above Start Threshold | Raise **Speech Start Threshold** (`50% → 60–68%`) and raise **Min Speech Duration** (`180 → 250 ms`). |
| Long pauses aren't getting trimmed in a noisy room | Background noise keeps Silero VAD active | Raise **Start/End Thresholds**, or transcribe the file and enable **Also trim transcript word gaps**. |
| Short words (*"Yes"*, *"No"*, *"OK"*) disappear | Word is shorter than Min Speech Duration | Lower **Min Speech Duration** (`180 → 100–120 ms`), or `Alt+Click` the cut word in the transcript to keep it. |
| Cutting a word in the transcript trims slightly too early/late | Model returned estimated segment timestamps or slight alignment drift | Use a `[Words]` STT model (e.g., Whisper / Deepgram), or zoom into the waveform and drag the green segment edge handle for millisecond precision. |
| Exported file is much quieter/louder than YouTube or podcasts | Raw recording wasn't loudness-leveled | Enable **Normalize Audio Loudness** in Export (`-14 LUFS` for YouTube, `-16 LUFS` for podcasts). |
