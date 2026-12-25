import {
  InlineTimelineItem,
  ManualOverride,
  TimeInterval,
  TranscriptData,
  VadAnalysisData,
  VadConfig,
  WordToken,
} from './types';

const EPSILON = 0.001; // 1 ms

/**
 * Clamp and normalize a list of intervals: sort by start, merge overlapping/touching intervals,
 * and drop intervals shorter than minLenSec.
 */
export function normalizeIntervals(
  intervals: TimeInterval[],
  totalDuration: number,
  mergeToleranceSec = EPSILON,
  minLenSec = 0.005
): TimeInterval[] {
  if (intervals.length === 0 || totalDuration <= 0) return [];

  const clamped: TimeInterval[] = [];
  for (const iv of intervals) {
    const s = Math.max(0, Math.min(totalDuration, iv.start));
    const e = Math.max(0, Math.min(totalDuration, iv.end));
    if (e - s > EPSILON) {
      clamped.push({ start: s, end: e });
    }
  }
  if (clamped.length === 0) return [];

  clamped.sort((a, b) => a.start - b.start || a.end - b.end);

  const merged: TimeInterval[] = [{ ...clamped[0] }];
  for (let i = 1; i < clamped.length; i++) {
    const prev = merged[merged.length - 1];
    const curr = clamped[i];
    if (curr.start <= prev.end + mergeToleranceSec) {
      if (curr.end > prev.end) {
        prev.end = curr.end;
      }
    } else {
      merged.push({ ...curr });
    }
  }

  return merged.filter((iv) => iv.end - iv.start >= minLenSec);
}

/**
 * Union a single interval into a sorted normalized interval array.
 */
export function unionInterval(
  intervals: TimeInterval[],
  add: TimeInterval,
  totalDuration: number
): TimeInterval[] {
  return normalizeIntervals([...intervals, add], totalDuration);
}

/**
 * Subtract a single interval from a sorted normalized interval array.
 */
export function subtractInterval(
  intervals: TimeInterval[],
  cut: TimeInterval,
  totalDuration: number
): TimeInterval[] {
  if (cut.end <= cut.start + EPSILON) return intervals;
  const out: TimeInterval[] = [];
  for (const iv of intervals) {
    if (iv.end <= cut.start + EPSILON || iv.start >= cut.end - EPSILON) {
      out.push(iv);
    } else {
      if (iv.start < cut.start - EPSILON) {
        out.push({ start: iv.start, end: cut.start });
      }
      if (iv.end > cut.end + EPSILON) {
        out.push({ start: cut.end, end: iv.end });
      }
    }
  }
  return normalizeIntervals(out, totalDuration);
}

/**
 * Invert kept intervals into cut intervals covering [0, totalDuration].
 */
export function invertIntervals(
  kept: TimeInterval[],
  totalDuration: number
): TimeInterval[] {
  if (totalDuration <= 0) return [];
  const norm = normalizeIntervals(kept, totalDuration);
  if (norm.length === 0) return [{ start: 0, end: totalDuration }];

  const cuts: TimeInterval[] = [];
  let cursor = 0;
  for (const iv of norm) {
    if (iv.start - cursor > 0.005) {
      cuts.push({ start: cursor, end: iv.start });
    }
    cursor = iv.end;
  }
  if (totalDuration - cursor > 0.005) {
    cuts.push({ start: cursor, end: totalDuration });
  }
  return cuts;
}

/**
 * Compute kept speech intervals purely from Silero VAD frame probabilities and VadConfig.
 * Runs in <2ms even for multi-hour recordings so sliders update in real time.
 */
export function computeVadKeptIntervals(
  vad: VadAnalysisData | null,
  config: VadConfig
): TimeInterval[] {
  if (!vad || vad.probabilities.length === 0 || vad.totalDuration <= 0) {
    return vad && vad.totalDuration > 0
      ? [{ start: 0, end: vad.totalDuration }]
      : [];
  }

  const probs = vad.probabilities;
  const hopSec = vad.hopSec;
  const totalDuration = vad.totalDuration;

  const startThresh = Math.max(0.01, Math.min(0.99, config.startThreshold));
  const endThresh = Math.max(0.01, Math.min(startThresh, config.endThreshold));
  const minSilenceSec = Math.max(0, config.minSilenceMs) / 1000;
  const minSpeechSec = Math.max(0, config.minSpeechMs) / 1000;
  const prePadSec = Math.max(0, config.prePadMs) / 1000;
  const postPadSec = Math.max(0, config.postPadMs) / 1000;
  const mergeGapSec = Math.max(0, config.mergeGapMs) / 1000;

  // Step 1: Hysteresis thresholding with minSilenceSec hang-time
  const rawSpeech: TimeInterval[] = [];
  let inSpeech = false;
  let speechStart = 0;
  let silenceStart: number | null = null;

  for (let i = 0; i < probs.length; i++) {
    const p = probs[i];
    const frameStart = i * hopSec;
    const frameEnd = Math.min(totalDuration, (i + 1) * hopSec);

    if (!inSpeech) {
      if (p >= startThresh) {
        inSpeech = true;
        speechStart = frameStart;
        silenceStart = null;
      }
    } else {
      if (p >= endThresh) {
        silenceStart = null;
      } else {
        if (silenceStart === null) {
          silenceStart = frameStart;
        }
        if (frameEnd - silenceStart >= minSilenceSec) {
          // Speech actually ended when silence began
          rawSpeech.push({ start: speechStart, end: silenceStart });
          inSpeech = false;
          silenceStart = null;
        }
      }
    }
  }

  if (inSpeech) {
    const endPos = silenceStart !== null ? silenceStart : totalDuration;
    rawSpeech.push({ start: speechStart, end: endPos });
  }

  // Step 2: Filter out bursts shorter than minSpeechSec
  const filtered = rawSpeech.filter((seg) => seg.end - seg.start >= minSpeechSec);

  // Step 3: Apply pre-speech and post-speech padding
  const padded = filtered.map((seg) => ({
    start: Math.max(0, seg.start - prePadSec),
    end: Math.min(totalDuration, seg.end + postPadSec),
  }));

  // Step 4: Merge regions whose gap is <= mergeGapSec
  return normalizeIntervals(padded, totalDuration, mergeGapSec, 0.01);
}

/**
 * Optionally compute cuts based on transcript word-to-word pauses longer than minSilenceMs.
 * Returns intervals to CUT (leaving prePadMs before the next word and postPadMs after the previous word).
 */
export function computeTranscriptWordGapCuts(
  words: WordToken[],
  config: VadConfig,
  totalDuration: number
): TimeInterval[] {
  if (!config.useTranscriptWordGaps || words.length === 0) return [];

  const minSilenceSec = Math.max(0, config.minSilenceMs) / 1000;
  const prePadSec = Math.max(0, config.prePadMs) / 1000;
  const postPadSec = Math.max(0, config.postPadMs) / 1000;

  const cuts: TimeInterval[] = [];

  // Leading silence before first word
  const firstStart = words[0].start;
  if (firstStart >= minSilenceSec) {
    const cutEnd = Math.max(0, firstStart - prePadSec);
    if (cutEnd > 0.02) {
      cuts.push({ start: 0, end: cutEnd });
    }
  }

  // Gaps between consecutive words
  for (let i = 0; i < words.length - 1; i++) {
    const prevEnd = words[i].end;
    const nextStart = words[i + 1].start;
    const gap = nextStart - prevEnd;
    if (gap >= minSilenceSec) {
      const cutStart = prevEnd + postPadSec;
      const cutEnd = nextStart - prePadSec;
      if (cutEnd - cutStart > 0.02) {
        cuts.push({ start: cutStart, end: cutEnd });
      }
    }
  }

  // Trailing silence after last word
  const lastEnd = words[words.length - 1].end;
  if (totalDuration - lastEnd >= minSilenceSec) {
    const cutStart = Math.min(totalDuration, lastEnd + postPadSec);
    if (totalDuration - cutStart > 0.02) {
      cuts.push({ start: cutStart, end: totalDuration });
    }
  }

  return normalizeIntervals(cuts, totalDuration);
}

/**
 * Compute the final effective kept intervals on the unified non-destructive timeline:
 * 1. Base VAD kept intervals (or full file if VAD hasn't run yet)
 * 2. Subtract transcript word-gap cuts if enabled
 * 3. Replay manual overrides in chronological order (manual overrides ALWAYS take precedence)
 */
export function computeEffectiveKeptIntervals(
  totalDuration: number,
  vad: VadAnalysisData | null,
  config: VadConfig,
  manualOverrides: ManualOverride[],
  words: WordToken[] = []
): TimeInterval[] {
  if (totalDuration <= 0) return [];

  let kept: TimeInterval[] = vad
    ? computeVadKeptIntervals(vad, config)
    : [{ start: 0, end: totalDuration }];

  if (config.useTranscriptWordGaps && words.length > 0) {
    const wordGapCuts = computeTranscriptWordGapCuts(words, config, totalDuration);
    for (const cut of wordGapCuts) {
      kept = subtractInterval(kept, cut, totalDuration);
    }
  }

  // Replay manual overrides in order so user Keep/Cut actions take precedence over VAD sliders
  for (const ov of manualOverrides) {
    if (ov.action === 'keep') {
      kept = unionInterval(kept, { start: ov.start, end: ov.end }, totalDuration);
    } else {
      kept = subtractInterval(kept, { start: ov.start, end: ov.end }, totalDuration);
    }
  }

  return normalizeIntervals(kept, totalDuration, 0.002, 0.01);
}

/**
 * Compute how much of [start, end] overlaps with `intervals`.
 * Returns overlapRatio in [0, 1] (0 = no overlap, 1 = fully covered).
 */
export function getIntervalOverlapRatio(
  start: number,
  end: number,
  intervals: TimeInterval[]
): number {
  const len = end - start;
  if (len <= EPSILON) {
    const mid = (start + end) / 2;
    for (const iv of intervals) {
      if (mid >= iv.start - EPSILON && mid <= iv.end + EPSILON) {
        return 1;
      }
    }
    return 0;
  }

  let overlap = 0;
  for (const iv of intervals) {
    if (iv.end <= start) continue;
    if (iv.start >= end) break;
    const os = Math.max(start, iv.start);
    const oe = Math.min(end, iv.end);
    if (oe > os) overlap += oe - os;
  }

  return Math.max(0, Math.min(1, overlap / len));
}

/**
 * Compute how much of [start, end] is kept vs cut by keptIntervals.
 * Returns cutRatio in [0, 1] (0 = fully kept, 1 = fully cut).
 */
export function getIntervalCutRatio(
  start: number,
  end: number,
  keptIntervals: TimeInterval[]
): number {
  return Math.max(0, Math.min(1, 1 - getIntervalOverlapRatio(start, end, keptIntervals)));
}

const TEXT_DELETE_REASONS = new Set<ManualOverride['reason']>(['word', 'search', 'filler']);

/**
 * Compute intervals corresponding specifically to manually deleted transcript text
 * (word cuts, search bulk cuts, and filler word cuts), accounting for subsequent
 * manual Keep overrides that restore previously deleted text.
 */
export function computeManuallyDeletedTextIntervals(
  totalDuration: number,
  manualOverrides: ManualOverride[]
): TimeInterval[] {
  if (totalDuration <= 0 || manualOverrides.length === 0) return [];

  let deleted: TimeInterval[] = [];
  for (const ov of manualOverrides) {
    if (ov.action === 'cut' && TEXT_DELETE_REASONS.has(ov.reason)) {
      deleted = unionInterval(deleted, { start: ov.start, end: ov.end }, totalDuration);
    } else if (ov.action === 'keep') {
      deleted = subtractInterval(deleted, { start: ov.start, end: ov.end }, totalDuration);
    }
  }

  return normalizeIntervals(deleted, totalDuration, 0.002, 0.01);
}

/**
 * Build an interleaved list of Word items and non-speech Gap items for the Inline/Markup transcript view.
 * Gaps are included whenever the space between words is >= minBadgeGapSec OR contains a cut region.
 */
export function buildInlineTimelineItems(
  words: WordToken[],
  keptIntervals: TimeInterval[],
  totalDuration: number,
  minBadgeGapSec = 0.25
): InlineTimelineItem[] {
  const items: InlineTimelineItem[] = [];
  if (words.length === 0) return items;

  const pushGapIfNotable = (start: number, end: number, indexKey: string) => {
    const dur = end - start;
    if (dur < 0.08) return;
    const cutRatio = getIntervalCutRatio(start, end, keptIntervals);
    const isCut = cutRatio >= 0.45;
    if (isCut || dur >= minBadgeGapSec) {
      items.push({
        type: 'gap',
        id: `gap-${indexKey}`,
        start,
        end,
        duration: dur,
        isCut,
      });
    }
  };

  pushGapIfNotable(0, words[0].start, 'lead');

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const cutRatio = getIntervalCutRatio(w.start, w.end, keptIntervals);
    items.push({
      type: 'word',
      word: w,
      isCut: cutRatio >= 0.5,
      cutRatio,
    });

    if (i < words.length - 1) {
      const next = words[i + 1];
      if (next.start > w.end + 0.05) {
        pushGapIfNotable(w.end, next.start, `${i}`);
      }
    }
  }

  pushGapIfNotable(words[words.length - 1].end, totalDuration, 'trail');
  return items;
}

/**
 * Effective splice crossfade duration between two adjacent kept segments.
 * Cannot exceed 40% of either neighboring segment length.
 */
export function effectiveCrossfadeSec(
  segA: TimeInterval,
  segB: TimeInterval,
  requestedCrossfadeSec: number
): number {
  if (requestedCrossfadeSec <= 0) return 0;
  const lenA = segA.end - segA.start;
  const lenB = segB.end - segB.start;
  return Math.max(0, Math.min(requestedCrossfadeSec, lenA * 0.4, lenB * 0.4));
}

/**
 * Total duration of the exported trimmed audio accounting for splice crossfades.
 */
export function computeTrimmedDuration(
  keptIntervals: TimeInterval[],
  crossfadeSec = 0
): number {
  if (keptIntervals.length === 0) return 0;
  let total = keptIntervals[0].end - keptIntervals[0].start;
  for (let i = 1; i < keptIntervals.length; i++) {
    const cf = effectiveCrossfadeSec(keptIntervals[i - 1], keptIntervals[i], crossfadeSec);
    total += keptIntervals[i].end - keptIntervals[i].start - cf;
  }
  return Math.max(0, total);
}

/**
 * Map a timestamp on the original timeline to the new trimmed timeline.
 * If the timestamp falls in a cut region, clamps to the splice point where that cut collapses.
 */
export function mapOriginalToTrimmedTime(
  origTime: number,
  keptIntervals: TimeInterval[],
  crossfadeSec = 0
): number {
  if (keptIntervals.length === 0) return 0;
  let acc = 0;

  for (let i = 0; i < keptIntervals.length; i++) {
    const iv = keptIntervals[i];
    const cf = i > 0 ? effectiveCrossfadeSec(keptIntervals[i - 1], iv, crossfadeSec) : 0;
    const segStartTrimmed = acc - cf;

    if (origTime < iv.start) {
      return Math.max(0, segStartTrimmed);
    }
    if (origTime <= iv.end) {
      return Math.max(0, segStartTrimmed + (origTime - iv.start));
    }
    acc = segStartTrimmed + (iv.end - iv.start);
  }

  return Math.max(0, acc);
}

/**
 * Find the next kept timestamp at or after `origTime` for skip-cuts playback.
 * Returns null if no kept audio remains after `origTime`.
 */
export function findNextKeptTime(
  origTime: number,
  keptIntervals: TimeInterval[]
): number | null {
  for (const iv of keptIntervals) {
    if (origTime < iv.start) {
      return iv.start;
    }
    if (origTime >= iv.start && origTime < iv.end - 0.005) {
      return origTime;
    }
  }
  return null;
}

export interface RetimedWord {
  id: string;
  text: string;
  start: number;
  end: number;
  originalStart: number;
  originalEnd: number;
  speaker?: string;
}

export interface RetimedCue {
  index: number;
  start: number;
  end: number;
  text: string;
  speaker?: string;
  words: RetimedWord[];
}

/**
 * Recalculate word timestamps onto the trimmed timeline, excluding cut words
 * and applying inline typo corrections.
 */
export function computeRetimedWords(
  words: WordToken[],
  keptIntervals: TimeInterval[],
  crossfadeSec = 0
): RetimedWord[] {
  const out: RetimedWord[] = [];
  for (const w of words) {
    const cutRatio = getIntervalCutRatio(w.start, w.end, keptIntervals);
    if (cutRatio >= 0.5) continue;

    const newStart = mapOriginalToTrimmedTime(w.start, keptIntervals, crossfadeSec);
    const newEnd = Math.max(
      newStart + 0.02,
      mapOriginalToTrimmedTime(w.end, keptIntervals, crossfadeSec)
    );
    out.push({
      id: w.id,
      text: (w.editedText ?? w.text).trim(),
      start: Number(newStart.toFixed(3)),
      end: Number(newEnd.toFixed(3)),
      originalStart: w.start,
      originalEnd: w.end,
      speaker: w.speaker,
    });
  }
  return out;
}

/**
 * Group re-timed words into subtitle cues (for SRT/VTT) breaking on speaker changes,
 * pauses > 0.9s, sentence punctuation, or max character/word lengths.
 */
export function buildRetimedCues(
  retimedWords: RetimedWord[],
  maxCharsPerCue = 72,
  maxDurationSec = 5.5
): RetimedCue[] {
  if (retimedWords.length === 0) return [];
  const cues: RetimedCue[] = [];
  let bucket: RetimedWord[] = [];
  let charCount = 0;

  const flush = () => {
    if (bucket.length === 0) return;
    cues.push({
      index: cues.length + 1,
      start: bucket[0].start,
      end: bucket[bucket.length - 1].end,
      text: bucket.map((w) => w.text).join(' '),
      speaker: bucket[0].speaker,
      words: bucket,
    });
    bucket = [];
    charCount = 0;
  };

  for (const w of retimedWords) {
    if (bucket.length > 0) {
      const prev = bucket[bucket.length - 1];
      const speakerChanged = w.speaker !== prev.speaker;
      const pauseBreak = w.start - prev.end > 0.9;
      const tooLong = charCount + w.text.length + 1 > maxCharsPerCue;
      const tooSlow = w.end - bucket[0].start > maxDurationSec;
      const prevEndedSentence = /[.!?]$/.test(prev.text) && bucket.length >= 4;

      if (speakerChanged || pauseBreak || tooLong || tooSlow || prevEndedSentence) {
        flush();
      }
    }
    bucket.push(w);
    charCount += w.text.length + 1;
  }
  flush();
  return cues;
}

function pad2(n: number): string {
  return String(Math.floor(n)).padStart(2, '0');
}

function pad3(n: number): string {
  return String(Math.floor(n)).padStart(3, '0');
}

export function formatSrtTime(sec: number): string {
  const clamped = Math.max(0, sec);
  const h = Math.floor(clamped / 3600);
  const m = Math.floor((clamped % 3600) / 60);
  const s = Math.floor(clamped % 60);
  const ms = Math.round((clamped - Math.floor(clamped)) * 1000);
  return `${pad2(h)}:${pad2(m)}:${pad2(s)},${pad3(Math.min(999, ms))}`;
}

export function formatVttTime(sec: number): string {
  return formatSrtTime(sec).replace(',', '.');
}

export function formatClockTime(sec: number): string {
  const clamped = Math.max(0, sec);
  const h = Math.floor(clamped / 3600);
  const m = Math.floor((clamped % 3600) / 60);
  const s = Math.floor(clamped % 60);
  const tenths = Math.floor((clamped - Math.floor(clamped)) * 10);
  if (h > 0) {
    return `${h}:${pad2(m)}:${pad2(s)}.${tenths}`;
  }
  return `${pad2(m)}:${pad2(s)}.${tenths}`;
}

export function generateRetimedTxt(retimedWords: RetimedWord[]): string {
  if (retimedWords.length === 0) return '';
  const paragraphs: string[] = [];
  let currentSpeaker = retimedWords[0].speaker;
  let currentWords: string[] = [];

  for (let i = 0; i < retimedWords.length; i++) {
    const w = retimedWords[i];
    const prev = i > 0 ? retimedWords[i - 1] : null;
    const speakerChanged = w.speaker !== currentSpeaker;
    const longPause = prev ? w.start - prev.end > 2.0 : false;

    if (currentWords.length > 0 && (speakerChanged || longPause)) {
      const prefix = currentSpeaker ? `${currentSpeaker}: ` : '';
      paragraphs.push(`${prefix}${currentWords.join(' ')}`);
      currentWords = [];
      currentSpeaker = w.speaker;
    }
    currentWords.push(w.text);
  }

  if (currentWords.length > 0) {
    const prefix = currentSpeaker ? `${currentSpeaker}: ` : '';
    paragraphs.push(`${prefix}${currentWords.join(' ')}`);
  }

  return paragraphs.join('\n\n') + '\n';
}

export function generateRetimedSrt(retimedWords: RetimedWord[]): string {
  const cues = buildRetimedCues(retimedWords);
  return (
    cues
      .map((c) => {
        const line = c.speaker ? `[${c.speaker}] ${c.text}` : c.text;
        return `${c.index}\n${formatSrtTime(c.start)} --> ${formatSrtTime(c.end)}\n${line}`;
      })
      .join('\n\n') + '\n'
  );
}

export function generateRetimedVtt(retimedWords: RetimedWord[]): string {
  const cues = buildRetimedCues(retimedWords);
  const body = cues
    .map((c) => {
      const line = c.speaker ? `<v ${c.speaker}>${c.text}</v>` : c.text;
      return `${formatVttTime(c.start)} --> ${formatVttTime(c.end)}\n${line}`;
    })
    .join('\n\n');
  return `WEBVTT\n\n${body}\n`;
}

export function generateRetimedJson(
  transcript: TranscriptData | null,
  retimedWords: RetimedWord[],
  keptIntervals: TimeInterval[],
  crossfadeSec: number
): string {
  const payload = {
    model: transcript?.model ?? null,
    language: transcript?.language ?? null,
    diarized: transcript?.diarized ?? false,
    trimmedDuration: Number(computeTrimmedDuration(keptIntervals, crossfadeSec).toFixed(3)),
    keptIntervals,
    text: retimedWords.map((w) => w.text).join(' '),
    words: retimedWords,
  };
  return JSON.stringify(payload, null, 2) + '\n';
}

/**
 * Normalize a word string for case-insensitive filler/search matching (strips punctuation).
 */
export function normalizeWordForMatch(text: string): string {
  return text
    .toLowerCase()
    .replace(/^[^a-z0-9']+|[^a-z0-9']+$/gi, '')
    .trim();
}
