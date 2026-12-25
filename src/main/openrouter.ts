import fs from 'node:fs';
import path from 'node:path';
import {
  OpenRouterSttModel,
  TimeInterval,
  TranscribeOptions,
  TranscribeProgress,
  TranscriptData,
  TranscriptSegment,
  VadAnalysisData,
  WordToken,
} from '../shared/types';
import { getCacheDir, sliceAudioChunkForStt } from './ffmpeg';

const OPENROUTER_BASE = 'https://openrouter.ai/api/v1';

const FALLBACK_STT_MODELS: OpenRouterSttModel[] = [
  {
    id: 'openai/whisper-large-v3-turbo',
    name: 'OpenAI Whisper Large v3 Turbo',
    description: 'Fast, accurate transcription with word-level timestamps.',
    supportsWordTimestamps: true,
    supportsDiarization: false,
    provider: 'openai',
  },
  {
    id: 'openai/whisper-1',
    name: 'OpenAI Whisper-1',
    description: 'Standard Whisper transcription with word and segment timestamps.',
    supportsWordTimestamps: true,
    supportsDiarization: false,
    provider: 'openai',
  },
  {
    id: 'openai/whisper-large-v3',
    name: 'OpenAI Whisper Large v3',
    description: 'High-accuracy multilingual transcription with word timestamps.',
    supportsWordTimestamps: true,
    supportsDiarization: false,
    provider: 'openai',
  },
  {
    id: 'deepgram/nova-3',
    name: 'Deepgram Nova 3',
    description: 'Low-latency speech recognition with word timestamps and diarization.',
    supportsWordTimestamps: true,
    supportsDiarization: true,
    provider: 'deepgram',
  },
  {
    id: 'deepgram/nova-2',
    name: 'Deepgram Nova 2',
    description: 'Speech-to-text with word-level timing and speaker diarization.',
    supportsWordTimestamps: true,
    supportsDiarization: true,
    provider: 'deepgram',
  },
  {
    id: 'mistralai/voxtral-mini-latest',
    name: 'Mistral Voxtral Mini',
    description: 'Mistral transcription model with timestamps and diarization support.',
    supportsWordTimestamps: true,
    supportsDiarization: true,
    provider: 'mistralai',
  },
];

function inferCapabilities(raw: Record<string, unknown>, id: string): {
  wordTimestamps: boolean;
  diarization: boolean;
} {
  const lowerId = id.toLowerCase();
  let explicitWordSupport: boolean | null = null;
  let explicitDiarizeSupport = false;

  // Inspect live OpenRouter output_modalities[].supported_parameters schema
  if (Array.isArray(raw.output_modalities)) {
    for (const mod of raw.output_modalities) {
      if (!mod || typeof mod !== 'object') continue;
      const m = mod as Record<string, unknown>;
      const sp = m.supported_parameters;
      if (sp && typeof sp === 'object' && !Array.isArray(sp)) {
        const spObj = sp as Record<string, unknown>;
        const tg = spObj.timestamp_granularities as
          | { items?: { values?: unknown[] }; values?: unknown[] }
          | undefined;
        const vals = tg?.items?.values ?? tg?.values;
        if (Array.isArray(vals)) {
          explicitWordSupport = vals.map((v) => String(v).toLowerCase()).includes('word');
        }
        if (
          'diarize' in spObj ||
          'diarization' in spObj ||
          'speaker_labels' in spObj
        ) {
          explicitDiarizeSupport = true;
        }
      }
    }
  }

  const desc = typeof raw.description === 'string' ? raw.description.toLowerCase() : '';
  const wordTimestamps =
    explicitWordSupport !== null
      ? explicitWordSupport
      : desc.includes('word-level timestamp') ||
        desc.includes('word timestamp') ||
        lowerId.includes('whisper') ||
        lowerId.includes('deepgram') ||
        lowerId.includes('nova') ||
        lowerId.includes('voxtral') ||
        lowerId.includes('scribe') ||
        lowerId.includes('assembly');

  const diarization =
    explicitDiarizeSupport ||
    desc.includes('diariz') ||
    lowerId.includes('diarize') ||
    lowerId.includes('deepgram') ||
    lowerId.includes('nova') ||
    lowerId.includes('scribe') ||
    lowerId.includes('voxtral');

  return { wordTimestamps, diarization };
}

function formatPricing(pricing: unknown): string | undefined {
  if (!pricing || typeof pricing !== 'object') return undefined;
  const p = pricing as Record<string, unknown>;
  const perMin = Number(p.audio_minute ?? p.per_minute ?? p.minute);
  if (Number.isFinite(perMin) && perMin > 0) {
    return `$${perMin.toFixed(4)}/min`;
  }
  const perSec = Number(p.audio_second ?? p.second ?? p.audio);
  if (Number.isFinite(perSec) && perSec > 0) {
    return `$${(perSec * 60).toFixed(4)}/min`;
  }
  return undefined;
}

/**
 * Fetch available OpenRouter Speech-to-Text models from GET /api/v1/audio/transcriptions/models.
 */
export async function listOpenRouterSttModels(apiKey?: string | null): Promise<{
  models: OpenRouterSttModel[];
  fromLiveCatalog: boolean;
  warning?: string;
}> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'HTTP-Referer': 'https://transcript-trimmer.local',
    'X-Title': 'Transcript Trimmer',
  };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  try {
    const res = await fetch(`${OPENROUTER_BASE}/audio/transcriptions/models`, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(12000),
    });

    if (!res.ok) {
      return {
        models: FALLBACK_STT_MODELS,
        fromLiveCatalog: false,
        warning: `OpenRouter STT catalog returned HTTP ${res.status}; showing built-in STT models.`,
      };
    }

    const json = (await res.json()) as Record<string, unknown> | unknown[];
    const rawList: unknown[] = Array.isArray(json)
      ? json
      : Array.isArray((json as Record<string, unknown>).data)
        ? ((json as Record<string, unknown>).data as unknown[])
        : Array.isArray((json as Record<string, unknown>).models)
          ? ((json as Record<string, unknown>).models as unknown[])
          : [];

    if (rawList.length === 0) {
      return {
        models: FALLBACK_STT_MODELS,
        fromLiveCatalog: false,
        warning: 'OpenRouter returned an empty STT model list; showing built-in defaults.',
      };
    }

    const models: OpenRouterSttModel[] = [];
    for (const item of rawList) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const id = String(obj.id ?? obj.slug ?? '').trim();
      if (!id) continue;
      const name = String(obj.name ?? id);
      const description = typeof obj.description === 'string' ? obj.description : undefined;
      const caps = inferCapabilities(obj, id);
      models.push({
        id,
        name,
        description,
        supportsWordTimestamps: caps.wordTimestamps,
        supportsDiarization: caps.diarization,
        pricingLabel: formatPricing(obj.pricing),
        provider: id.includes('/') ? id.split('/')[0] : undefined,
      });
    }

    // Sort word-timestamp-capable models first, then alphabetically
    models.sort((a, b) => {
      if (a.supportsWordTimestamps !== b.supportsWordTimestamps) {
        return a.supportsWordTimestamps ? -1 : 1;
      }
      return a.name.localeCompare(b.name);
    });

    return { models, fromLiveCatalog: true };
  } catch (err) {
    return {
      models: FALLBACK_STT_MODELS,
      fromLiveCatalog: false,
      warning: `Could not reach OpenRouter STT catalog (${err instanceof Error ? err.message : String(err)}); showing built-in defaults.`,
    };
  }
}

/**
 * Compute optimal chunk intervals (~6 min each) split at the lowest Silero VAD speech probability
 * near each boundary so we never slice mid-word and always stay under OpenRouter's 25 MB / 60s timeout.
 */
export function planAudioChunks(
  totalDuration: number,
  vad: VadAnalysisData | null,
  targetChunkSec = 360,
  searchRadiusSec = 45
): TimeInterval[] {
  if (totalDuration <= targetChunkSec + 60) {
    return [{ start: 0, end: totalDuration }];
  }

  const chunks: TimeInterval[] = [];
  let cursor = 0;

  while (cursor < totalDuration - 0.1) {
    const remaining = totalDuration - cursor;
    if (remaining <= targetChunkSec + 60) {
      chunks.push({ start: cursor, end: totalDuration });
      break;
    }

    const idealSplit = cursor + targetChunkSec;
    let bestSplit = idealSplit;

    if (vad && vad.probabilities.length > 0 && vad.hopSec > 0) {
      const minT = Math.max(cursor + 60, idealSplit - searchRadiusSec);
      const maxT = Math.min(totalDuration - 30, idealSplit + searchRadiusSec);
      const minIdx = Math.max(0, Math.floor(minT / vad.hopSec));
      const maxIdx = Math.min(vad.probabilities.length - 1, Math.floor(maxT / vad.hopSec));

      // Use a small 7-frame (~220ms) moving average to find the quietest pause center
      const halfWin = 3;
      let bestScore = Number.POSITIVE_INFINITY;

      for (let i = minIdx; i <= maxIdx; i++) {
        let sum = 0;
        let count = 0;
        for (let k = Math.max(0, i - halfWin); k <= Math.min(vad.probabilities.length - 1, i + halfWin); k++) {
          sum += vad.probabilities[k];
          count++;
        }
        const avgProb = sum / Math.max(1, count);
        // Tiny preference for staying near idealSplit when silence is equally quiet
        const distPenalty = (Math.abs(i * vad.hopSec - idealSplit) / searchRadiusSec) * 0.02;
        const score = avgProb + distPenalty;
        if (score < bestScore) {
          bestScore = score;
          bestSplit = (i + 0.5) * vad.hopSec;
        }
      }
    }

    chunks.push({ start: cursor, end: bestSplit });
    cursor = bestSplit;
  }

  return chunks;
}

interface RawChunkTranscript {
  words: WordToken[];
  segments: TranscriptSegment[];
  estimatedWordTimings: boolean;
  detectedLanguage?: string;
}

/**
 * Estimate word-level timings proportionally across a segment when a provider only returns segment timestamps.
 */
function interpolateWordsFromSegment(
  text: string,
  segStart: number,
  segEnd: number,
  idPrefix: string,
  speaker?: string
): WordToken[] {
  const parts = text.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return [];

  const totalDur = Math.max(0.05, segEnd - segStart);
  const weights = parts.map((p) => Math.max(1, p.replace(/[^a-z0-9]/gi, '').length));
  const totalWeight = weights.reduce((a, b) => a + b, 0);

  let cursor = segStart;
  return parts.map((wordText, idx) => {
    const dur = (weights[idx] / totalWeight) * totalDur;
    const start = cursor;
    const end = idx === parts.length - 1 ? segEnd : cursor + dur;
    cursor = end;
    return {
      id: `${idPrefix}-ew-${idx}`,
      text: wordText,
      start: Number(start.toFixed(3)),
      end: Number(Math.max(start + 0.02, end).toFixed(3)),
      speaker,
      estimated: true,
    };
  });
}

function parseOpenRouterSttResponse(
  payload: Record<string, unknown>,
  offsetSec: number,
  chunkIndex: number,
  chunkDuration: number
): RawChunkTranscript {
  const detectedLanguage =
    typeof payload.language === 'string' ? payload.language : undefined;

  const rawSegments = Array.isArray(payload.segments)
    ? (payload.segments as Record<string, unknown>[])
    : [];

  const segments: TranscriptSegment[] = rawSegments.map((seg, idx) => {
    const s = Number(seg.start ?? 0) + offsetSec;
    const e = Number(seg.end ?? seg.start ?? 0) + offsetSec;
    const speaker =
      seg.speaker !== undefined && seg.speaker !== null
        ? String(seg.speaker)
        : undefined;
    return {
      id: `c${chunkIndex}-seg-${idx}`,
      start: Number(s.toFixed(3)),
      end: Number(Math.max(s + 0.02, e).toFixed(3)),
      text: String(seg.text ?? '').trim(),
      speaker,
    };
  });

  // Collect words from top-level payload.words OR nested segment.words
  const rawWords: Array<Record<string, unknown>> = [];
  if (Array.isArray(payload.words) && payload.words.length > 0) {
    for (const w of payload.words) {
      if (w && typeof w === 'object') rawWords.push(w as Record<string, unknown>);
    }
  } else {
    for (const seg of rawSegments) {
      if (Array.isArray(seg.words)) {
        for (const w of seg.words) {
          if (w && typeof w === 'object') {
            rawWords.push({
              ...(w as Record<string, unknown>),
              speaker: (w as Record<string, unknown>).speaker ?? seg.speaker,
            });
          }
        }
      }
    }
  }

  let words: WordToken[] = [];
  let estimatedWordTimings = false;

  if (rawWords.length > 0) {
    words = rawWords
      .map((w, idx) => {
        const text = String(w.word ?? w.text ?? '').trim();
        if (!text) return null;
        const start = Number(w.start ?? 0) + offsetSec;
        const end = Number(w.end ?? start + 0.08) + offsetSec;
        let speaker =
          w.speaker !== undefined && w.speaker !== null ? String(w.speaker) : undefined;

        // If speaker wasn't attached directly on the word, look it up from overlapping segment
        if (!speaker && segments.length > 0) {
          const mid = (start + end) / 2;
          const seg = segments.find((sg) => mid >= sg.start - 0.05 && mid <= sg.end + 0.05);
          if (seg?.speaker) speaker = seg.speaker;
        }

        const conf =
          typeof w.confidence === 'number'
            ? w.confidence
            : typeof w.probability === 'number'
              ? w.probability
              : undefined;

        return {
          id: `c${chunkIndex}-w-${idx}`,
          text,
          start: Number(start.toFixed(3)),
          end: Number(Math.max(start + 0.02, end).toFixed(3)),
          speaker,
          confidence: conf,
          estimated: false,
        } as WordToken;
      })
      .filter((w): w is WordToken => w !== null);
  } else if (segments.length > 0) {
    // Segment-only model fallback: estimate word timings proportionally
    estimatedWordTimings = true;
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      words.push(
        ...interpolateWordsFromSegment(
          seg.text,
          seg.start,
          seg.end,
          `c${chunkIndex}-s${i}`,
          seg.speaker
        )
      );
    }
  } else if (typeof payload.text === 'string' && payload.text.trim().length > 0) {
    // Plain text fallback if provider ignored verbose_json completely
    estimatedWordTimings = true;
    words = interpolateWordsFromSegment(
      payload.text,
      offsetSec,
      offsetSec + chunkDuration,
      `c${chunkIndex}-plain`
    );
    segments.push({
      id: `c${chunkIndex}-seg-0`,
      start: Number(offsetSec.toFixed(3)),
      end: Number((offsetSec + chunkDuration).toFixed(3)),
      text: payload.text.trim(),
    });
  }

  return { words, segments, estimatedWordTimings, detectedLanguage };
}

async function sendChunkToOpenRouter(
  chunkPath: string,
  options: TranscribeOptions,
  apiKey: string
): Promise<Record<string, unknown>> {
  const fileBuffer = await fs.promises.readFile(chunkPath);
  const baseHeaders: Record<string, string> = {
    Authorization: `Bearer ${apiKey}`,
    'HTTP-Referer': 'https://transcript-trimmer.local',
    'X-Title': 'Transcript Trimmer',
  };

  // Attempt 1: Multipart/form-data (OpenAI-compatible OpenRouter STT upload)
  const form = new FormData();
  form.append('file', new Blob([fileBuffer], { type: 'audio/mpeg' }), path.basename(chunkPath));
  form.append('model', options.model);
  form.append('response_format', 'verbose_json');
  form.append('timestamp_granularities[]', 'word');
  form.append('timestamp_granularities[]', 'segment');
  if (options.language && options.language !== 'auto') {
    form.append('language', options.language);
  }
  if (options.diarize) {
    form.append('diarize', 'true');
  }

  let res = await fetch(`${OPENROUTER_BASE}/audio/transcriptions`, {
    method: 'POST',
    headers: baseHeaders,
    body: form,
    signal: AbortSignal.timeout(90000),
  });

  // Fallback Attempt 2: JSON input_audio base64 format if multipart was rejected with 400/415/422
  if (!res.ok && (res.status === 400 || res.status === 415 || res.status === 422)) {
    const firstErr = await res.text();
    const jsonBody: Record<string, unknown> = {
      model: options.model,
      input_audio: {
        data: fileBuffer.toString('base64'),
        format: 'mp3',
      },
      response_format: 'verbose_json',
      timestamp_granularities: ['word', 'segment'],
    };
    if (options.language && options.language !== 'auto') {
      jsonBody.language = options.language;
    }
    if (options.diarize) {
      jsonBody.diarize = true;
    }

    const res2 = await fetch(`${OPENROUTER_BASE}/audio/transcriptions`, {
      method: 'POST',
      headers: {
        ...baseHeaders,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(jsonBody),
      signal: AbortSignal.timeout(90000),
    });

    if (!res2.ok) {
      const secondErr = await res2.text();
      throw new Error(
        `OpenRouter transcription failed (HTTP ${res2.status}): ${secondErr || firstErr}`
      );
    }
    res = res2;
  } else if (!res.ok) {
    const errText = await res.text();
    throw new Error(`OpenRouter transcription failed (HTTP ${res.status}): ${errText}`);
  }

  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    return (await res.json()) as Record<string, unknown>;
  }
  const text = await res.text();
  return { text };
}

/**
 * Transcribe the full audio file using OpenRouter STT with smart silence-boundary chunking.
 */
export async function transcribeWithOpenRouter(
  filePath: string,
  totalDuration: number,
  vad: VadAnalysisData | null,
  options: TranscribeOptions,
  apiKey: string,
  onProgress?: (progress: TranscribeProgress) => void
): Promise<TranscriptData> {
  if (!apiKey) {
    throw new Error('OpenRouter API key is not configured. Add it in Settings or set OPENROUTER_API_KEY.');
  }

  const chunks = planAudioChunks(totalDuration, vad);
  const workDir = fs.mkdtempSync(path.join(getCacheDir(), 'stt-'));

  const allWords: WordToken[] = [];
  const allSegments: TranscriptSegment[] = [];
  let anyEstimated = false;
  let detectedLanguage: string | undefined;

  try {
    for (let i = 0; i < chunks.length; i++) {
      const chunk = chunks[i];
      const chunkPath = path.join(workDir, `chunk-${i}.mp3`);

      onProgress?.({
        stage: 'chunking',
        chunkIndex: i + 1,
        totalChunks: chunks.length,
        percent: Math.round((i / chunks.length) * 90),
        message: `Preparing audio chunk ${i + 1} of ${chunks.length}...`,
      });

      await sliceAudioChunkForStt(filePath, chunk.start, chunk.end, chunkPath);

      onProgress?.({
        stage: 'uploading',
        chunkIndex: i + 1,
        totalChunks: chunks.length,
        percent: Math.round(((i + 0.35) / chunks.length) * 90),
        message: `Transcribing chunk ${i + 1} of ${chunks.length} with ${options.model}...`,
      });

      const raw = await sendChunkToOpenRouter(chunkPath, options, apiKey);
      const parsed = parseOpenRouterSttResponse(raw, chunk.start, i, chunk.end - chunk.start);

      allWords.push(...parsed.words);
      allSegments.push(...parsed.segments);
      if (parsed.estimatedWordTimings) anyEstimated = true;
      if (!detectedLanguage && parsed.detectedLanguage) {
        detectedLanguage = parsed.detectedLanguage;
      }
    }

    onProgress?.({
      stage: 'stitching',
      chunkIndex: chunks.length,
      totalChunks: chunks.length,
      percent: 96,
      message: 'Aligning transcript timestamps...',
    });

    // Ensure monotonic ordering and clamp within [0, totalDuration]
    allWords.sort((a, b) => a.start - b.start);
    for (const w of allWords) {
      w.start = Math.max(0, Math.min(totalDuration, w.start));
      w.end = Math.max(w.start + 0.02, Math.min(totalDuration, w.end));
    }

    const hasSpeakers = allWords.some((w) => Boolean(w.speaker));

    onProgress?.({
      stage: 'done',
      chunkIndex: chunks.length,
      totalChunks: chunks.length,
      percent: 100,
      message: `Transcribed ${allWords.length} words.`,
    });

    return {
      model: options.model,
      language: detectedLanguage ?? (options.language !== 'auto' ? options.language : undefined),
      diarized: Boolean(options.diarize && hasSpeakers),
      estimatedWordTimings: anyEstimated,
      createdAt: new Date().toISOString(),
      words: allWords,
      segments: allSegments,
    };
  } finally {
    try {
      fs.rmSync(workDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
}
