import { describe, expect, it } from 'vitest';
import {
  buildInlineTimelineItems,
  computeEffectiveKeptIntervals,
  computeManuallyDeletedTextIntervals,
  computeRetimedWords,
  computeTrimmedDuration,
  computeVadKeptIntervals,
  findNextKeptTime,
  generateRetimedSrt,
  generateRetimedTxt,
  generateRetimedVtt,
  getIntervalCutRatio,
  getIntervalOverlapRatio,
  mapOriginalToTrimmedTime,
} from '../src/shared/timelineEngine';
import {
  DEFAULT_VAD_CONFIG,
  ManualOverride,
  VadAnalysisData,
  VadConfig,
  WordToken,
} from '../src/shared/types';
import { planAudioChunks } from '../src/main/openrouter';

function makeVadFromRanges(
  totalDuration: number,
  speechRanges: Array<[number, number]>,
  hopSec = 0.032
): VadAnalysisData {
  const count = Math.ceil(totalDuration / hopSec);
  const probs = new Array<number>(count).fill(0.05);
  for (let i = 0; i < count; i++) {
    const t = (i + 0.5) * hopSec;
    for (const [s, e] of speechRanges) {
      if (t >= s && t <= e) {
        probs[i] = 0.92;
      }
    }
  }
  return {
    sampleRate: 16000,
    frameSamples: 512,
    hopSec,
    totalDuration,
    probabilities: probs,
  };
}

describe('timelineEngine', () => {
  it('detects speech with hysteresis, minSilenceMs, minSpeechMs, padding, and mergeGapMs', () => {
    // 10s audio: speech [1.0..2.5], tiny blip [3.5..3.58], speech [5.0..7.0]
    const vad = makeVadFromRanges(10, [
      [1.0, 2.5],
      [3.5, 3.58],
      [5.0, 7.0],
    ]);

    const cfg: VadConfig = {
      ...DEFAULT_VAD_CONFIG,
      startThreshold: 0.5,
      endThreshold: 0.35,
      minSilenceMs: 400,
      minSpeechMs: 200,
      prePadMs: 100,
      postPadMs: 100,
      mergeGapMs: 150,
    };

    const kept = computeVadKeptIntervals(vad, cfg);
    expect(kept).toHaveLength(2);
    // First segment padded around [1.0..2.5] -> ~[0.9..2.6]
    expect(kept[0].start).toBeGreaterThan(0.8);
    expect(kept[0].start).toBeLessThan(1.0);
    expect(kept[0].end).toBeGreaterThan(2.5);
    expect(kept[0].end).toBeLessThan(2.75);
    // Tiny 80ms blip at 3.5s was filtered out by minSpeechMs=200ms
    expect(kept[1].start).toBeGreaterThan(4.8);
    expect(kept[1].end).toBeGreaterThan(7.0);
  });

  it('merges nearby speech segments when gap is below minSilenceMs or mergeGapMs', () => {
    const vad = makeVadFromRanges(6, [
      [1.0, 2.0],
      [2.25, 3.5],
    ]);

    const kept = computeVadKeptIntervals(vad, {
      ...DEFAULT_VAD_CONFIG,
      minSilenceMs: 400,
      prePadMs: 50,
      postPadMs: 50,
    });

    expect(kept).toHaveLength(1);
    expect(kept[0].start).toBeLessThan(1.0);
    expect(kept[0].end).toBeGreaterThan(3.5);
  });

  it('gives manual Keep and Cut overrides precedence even when VAD sliders move', () => {
    const vad = makeVadFromRanges(10, [[1.0, 4.0]]);
    const overrides: ManualOverride[] = [
      // Manually cut [2.0..2.6] inside VAD speech
      { id: 'ov-1', start: 2.0, end: 2.6, action: 'cut', reason: 'word' },
      // Manually keep [6.0..7.0] inside VAD silence
      { id: 'ov-2', start: 6.0, end: 7.0, action: 'keep', reason: 'gap' },
    ];

    const kept = computeEffectiveKeptIntervals(10, vad, DEFAULT_VAD_CONFIG, overrides);
    // Expect 3 segments: [~0.88..2.0], [2.6..~4.15], and [6.0..7.0]
    expect(kept).toHaveLength(3);
    expect(kept[0].end).toBeCloseTo(2.0, 2);
    expect(kept[1].start).toBeCloseTo(2.6, 2);
    expect(kept[2].start).toBeCloseTo(6.0, 2);
    expect(kept[2].end).toBeCloseTo(7.0, 2);
  });

  it('supports optional transcript word-gap pause trimming', () => {
    const vad = makeVadFromRanges(8, [[0.5, 7.5]]); // VAD thinks all of it is speech (e.g. noisy room)
    const words: WordToken[] = [
      { id: 'w1', text: 'Hello', start: 0.6, end: 1.0 },
      // 2.0s pause between words!
      { id: 'w2', text: 'world.', start: 3.0, end: 3.6 },
    ];

    const kept = computeEffectiveKeptIntervals(
      8,
      vad,
      {
        ...DEFAULT_VAD_CONFIG,
        minSilenceMs: 500,
        prePadMs: 100,
        postPadMs: 100,
        useTranscriptWordGaps: true,
      },
      [],
      words
    );

    // Pause [1.1..2.9] should be cut!
    expect(kept.length).toBeGreaterThanOrEqual(2);
    expect(kept[0].end).toBeCloseTo(1.1, 2);
    expect(kept[1].start).toBeCloseTo(2.9, 2);
  });

  it('maps original timestamps to trimmed timeline and generates re-timed SRT/VTT/TXT', () => {
    const kept = [
      { start: 1.0, end: 3.0 }, // 2.0s
      { start: 6.0, end: 8.0 }, // 2.0s
    ];
    const crossfadeSec = 0.02;

    expect(computeTrimmedDuration(kept, crossfadeSec)).toBeCloseTo(3.98, 3);
    expect(mapOriginalToTrimmedTime(1.5, kept, crossfadeSec)).toBeCloseTo(0.5, 3);
    expect(mapOriginalToTrimmedTime(6.5, kept, crossfadeSec)).toBeCloseTo(2.48, 3);
    expect(findNextKeptTime(4.0, kept)).toBeCloseTo(6.0, 3);
    expect(findNextKeptTime(9.0, kept)).toBeNull();

    const words: WordToken[] = [
      { id: 'w1', text: 'First', start: 1.2, end: 1.8, speaker: 'Speaker 1' },
      { id: 'w2', text: 'deleted', start: 4.0, end: 4.5, speaker: 'Speaker 1' },
      { id: 'w3', text: 'second', editedText: 'Second!', start: 6.2, end: 6.9, speaker: 'Speaker 2' },
    ];

    const retimed = computeRetimedWords(words, kept, crossfadeSec);
    expect(retimed).toHaveLength(2);
    expect(retimed[0].text).toBe('First');
    expect(retimed[0].start).toBeCloseTo(0.2, 2);
    expect(retimed[1].text).toBe('Second!'); // inline typo edit preserved
    expect(retimed[1].start).toBeCloseTo(2.18, 2);

    const srt = generateRetimedSrt(retimed);
    expect(srt).toContain('[Speaker 1] First');
    expect(srt).toContain('[Speaker 2] Second!');
    expect(srt).toContain('00:00:00,200 --> 00:00:00,800');

    const vtt = generateRetimedVtt(retimed);
    expect(vtt.startsWith('WEBVTT')).toBe(true);
    expect(vtt).toContain('<v Speaker 2>Second!</v>');

    const txt = generateRetimedTxt(retimed);
    expect(txt).toContain('Speaker 1: First');
    expect(txt).toContain('Speaker 2: Second!');
  });

  it('builds interleaved inline word and gap badge items', () => {
    const words: WordToken[] = [
      { id: 'w1', text: 'One', start: 1.0, end: 1.4 },
      { id: 'w2', text: 'Two', start: 3.2, end: 3.6 },
    ];
    const kept = [
      { start: 0.9, end: 1.5 },
      { start: 3.1, end: 3.7 },
    ];
    const items = buildInlineTimelineItems(words, kept, 5.0);
    const gaps = items.filter((i) => i.type === 'gap');
    expect(gaps.length).toBeGreaterThanOrEqual(2);
    expect(gaps.some((g) => g.isCut && g.duration > 1.5)).toBe(true);
  });

  it('tracks manually deleted text intervals separately from VAD/waveform cuts and honors restores', () => {
    const overrides: ManualOverride[] = [
      // Manually deleted word
      { id: 'c1', start: 1.0, end: 1.5, action: 'cut', reason: 'word' },
      // Manually deleted filler
      { id: 'c2', start: 2.0, end: 2.4, action: 'cut', reason: 'filler' },
      // Manually deleted search match
      { id: 'c3', start: 3.0, end: 3.5, action: 'cut', reason: 'search' },
      // Waveform cut should NOT count as manually deleted text
      { id: 'c4', start: 4.0, end: 4.6, action: 'cut', reason: 'waveform' },
      // Gap cut should NOT count as manually deleted text
      { id: 'c5', start: 5.0, end: 5.8, action: 'cut', reason: 'gap' },
      // Restoring the filler word removes it from manually deleted text intervals
      { id: 'k1', start: 1.98, end: 2.42, action: 'keep', reason: 'word' },
    ];

    const deleted = computeManuallyDeletedTextIntervals(10, overrides);
    expect(deleted).toHaveLength(2);
    expect(getIntervalOverlapRatio(1.05, 1.45, deleted)).toBeCloseTo(1, 3); // word delete
    expect(getIntervalOverlapRatio(2.05, 2.35, deleted)).toBe(0); // restored filler
    expect(getIntervalOverlapRatio(3.05, 3.45, deleted)).toBeCloseTo(1, 3); // search delete
    expect(getIntervalOverlapRatio(4.05, 4.55, deleted)).toBe(0); // waveform cut excluded
    expect(getIntervalOverlapRatio(5.1, 5.7, deleted)).toBe(0); // gap cut excluded
  });

  it('marks cut filler words (including zero-duration word timestamps) as cut', () => {
    const vad = makeVadFromRanges(10, [[1.0, 5.0]]);
    const overrides: ManualOverride[] = [
      // Filler cut around a zero-duration word timestamp at 3.0s
      { id: 'f1', start: 2.985, end: 3.015, action: 'cut', reason: 'filler' },
    ];
    const kept = computeEffectiveKeptIntervals(10, vad, DEFAULT_VAD_CONFIG, overrides);
    expect(getIntervalCutRatio(3.0, 3.0, kept)).toBe(1);
    expect(getIntervalCutRatio(2.0, 2.0, kept)).toBe(0);
  });

  it('plans smart OpenRouter audio chunks at quietest VAD silence boundaries', () => {
    // 15-minute file with continuous speech EXCEPT a quiet pause at 345s..350s and 710s..715s
    const total = 900;
    const hopSec = 0.5;
    const count = Math.ceil(total / hopSec);
    const probs = new Array<number>(count).fill(0.85);
    for (let i = 0; i < count; i++) {
      const t = i * hopSec;
      if ((t >= 345 && t <= 350) || (t >= 710 && t <= 715)) {
        probs[i] = 0.02;
      }
    }
    const vad: VadAnalysisData = {
      sampleRate: 16000,
      frameSamples: 512,
      hopSec,
      totalDuration: total,
      probabilities: probs,
    };

    const chunks = planAudioChunks(total, vad, 360, 45);
    expect(chunks.length).toBeGreaterThanOrEqual(2);
    // First split should land right inside the quiet pause [345..350]
    expect(chunks[0].end).toBeGreaterThanOrEqual(345);
    expect(chunks[0].end).toBeLessThanOrEqual(350.5);
    // Chunks must tile [0, total] seamlessly
    expect(chunks[0].start).toBe(0);
    expect(chunks[chunks.length - 1].end).toBe(total);
  });
});
