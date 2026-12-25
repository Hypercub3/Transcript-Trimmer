export interface VadConfig {
  startThreshold: number;       // 0.05 - 0.95 (Silero speech probability to start speech)
  endThreshold: number;         // 0.05 - 0.95 (Silero hysteresis threshold to end speech)
  minSilenceMs: number;         // Minimum silence gap (ms) before trimming
  minSpeechMs: number;          // Minimum continuous speech burst (ms) to keep
  prePadMs: number;             // Audio padding (ms) kept before speech start
  postPadMs: number;            // Audio padding (ms) kept after speech end
  mergeGapMs: number;           // Merge kept segments separated by less than this (ms)
  crossfadeMs: number;          // Crossfade duration (ms) at splices
  useTranscriptWordGaps: boolean; // Also trim silence gaps between adjacent transcript words
}

export interface VadPreset {
  id: string;
  name: string;
  builtin?: boolean;
  config: VadConfig;
}

export interface TimeInterval {
  start: number; // seconds
  end: number;   // seconds
}

export interface ManualOverride {
  id: string;
  start: number;
  end: number;
  action: 'keep' | 'cut';
  reason?: 'word' | 'gap' | 'waveform' | 'search' | 'filler';
}

export interface WordToken {
  id: string;
  text: string;
  editedText?: string;
  start: number; // seconds on original timeline
  end: number;   // seconds on original timeline
  speaker?: string;
  confidence?: number;
  estimated?: boolean;
}

export interface TranscriptSegment {
  id: string;
  start: number;
  end: number;
  text: string;
  speaker?: string;
}

export interface TranscriptData {
  model: string;
  language?: string;
  diarized: boolean;
  estimatedWordTimings: boolean;
  createdAt: string;
  words: WordToken[];
  segments: TranscriptSegment[];
}

export interface VadAnalysisData {
  sampleRate: number;
  frameSamples: number;
  hopSec: number;
  totalDuration: number;
  probabilities: number[]; // length = frameCount, values in [0, 1]
}

export interface WaveformData {
  duration: number;
  samplesPerSecond: number;
  peaks: number[]; // normalized [0, 1] peak amplitude per bucket
}

export interface MediaInfo {
  filePath: string;
  fileName: string;
  playbackFilePath: string;
  playbackUrl: string;
  duration: number;
  sampleRate: number;
  channels: number;
  codec: string;
  formatName: string;
  hasVideo: boolean;
  fileSizeBytes: number;
}

export interface OpenRouterSttModel {
  id: string;
  name: string;
  description?: string;
  supportsWordTimestamps: boolean;
  supportsDiarization: boolean;
  pricingLabel?: string;
  provider?: string;
}

export interface TranscribeOptions {
  model: string;
  language?: string;
  diarize: boolean;
}

export interface TranscribeProgress {
  stage: 'chunking' | 'uploading' | 'stitching' | 'done';
  chunkIndex: number;
  totalChunks: number;
  percent: number;
  message: string;
}

export type AudioExportFormat = 'wav' | 'mp3' | 'm4a' | 'flac' | 'ogg';

export interface ExportOptions {
  outputPath: string;
  format: AudioExportFormat;
  bitrateKbps?: number;
  crossfadeMs: number;
  normalizeLoudness: boolean;
  targetLufs?: number;
  exportTranscripts: {
    txt: boolean;
    srt: boolean;
    vtt: boolean;
    json: boolean;
  };
}

export interface ExportProgress {
  percent: number;
  message: string;
}

export interface ExportResult {
  audioPath: string;
  transcriptPaths: string[];
  trimmedDuration: number;
}

export type TranscriptViewMode = 'inline' | 'clean' | 'diff';

export interface ProjectFileData {
  version: 1;
  savedAt: string;
  sourceFilePath: string;
  sourceFileName: string;
  vadConfig: VadConfig;
  manualOverrides: ManualOverride[];
  vadAnalysis: VadAnalysisData | null;
  waveform: WaveformData | null;
  transcript: TranscriptData | null;
  fillerWords: string[];
  transcribeOptions: TranscribeOptions;
}

export type StartupBehavior = 'restore-prompt' | 'clean-canvas';

export interface PreviousSessionSummary {
  savedAt: string;
  sourceFilePath: string;
  sourceFileName: string;
  projectPath: string | null;
  sourceExists: boolean;
  hasTranscript: boolean;
  wordCount: number;
  manualOverrideCount: number;
  duration: number;
}

export interface PreviousSessionData {
  version: 1;
  projectPath: string | null;
  project: ProjectFileData;
}

export interface AppSettings {
  hasApiKey: boolean;
  apiKeySource: 'stored' | 'env' | 'none';
  ffmpegPath: string | null;
  ffprobePath: string | null;
  isPortable?: boolean;
  dataDir?: string;
  customPresets: VadPreset[];
  defaultFillerWords: string[];
  lastModel: string;
  theme: 'dark' | 'light';
  startupBehavior: StartupBehavior;
}

export interface TimelineItemWord {
  type: 'word';
  word: WordToken;
  isCut: boolean;
  cutRatio: number; // 0 = fully kept, 1 = fully cut
}

export interface TimelineItemGap {
  type: 'gap';
  id: string;
  start: number;
  end: number;
  duration: number;
  isCut: boolean;
}

export type InlineTimelineItem = TimelineItemWord | TimelineItemGap;

export const DEFAULT_VAD_CONFIG: VadConfig = {
  startThreshold: 0.5,
  endThreshold: 0.35,
  minSilenceMs: 500,
  minSpeechMs: 180,
  prePadMs: 120,
  postPadMs: 150,
  mergeGapMs: 150,
  crossfadeMs: 15,
  useTranscriptWordGaps: false,
};

export const BUILTIN_VAD_PRESETS: VadPreset[] = [
  {
    id: 'preset-natural',
    name: 'Natural Conversation',
    builtin: true,
    config: { ...DEFAULT_VAD_CONFIG },
  },
  {
    id: 'preset-tight',
    name: 'Tight / Jump-Cut',
    builtin: true,
    config: {
      startThreshold: 0.52,
      endThreshold: 0.38,
      minSilenceMs: 250,
      minSpeechMs: 120,
      prePadMs: 60,
      postPadMs: 80,
      mergeGapMs: 80,
      crossfadeMs: 12,
      useTranscriptWordGaps: true,
    },
  },
  {
    id: 'preset-podcast',
    name: 'Podcast / Relaxed',
    builtin: true,
    config: {
      startThreshold: 0.45,
      endThreshold: 0.3,
      minSilenceMs: 900,
      minSpeechMs: 220,
      prePadMs: 200,
      postPadMs: 250,
      mergeGapMs: 250,
      crossfadeMs: 20,
      useTranscriptWordGaps: false,
    },
  },
  {
    id: 'preset-aggressive',
    name: 'Aggressive Noise Rejection',
    builtin: true,
    config: {
      startThreshold: 0.68,
      endThreshold: 0.5,
      minSilenceMs: 350,
      minSpeechMs: 250,
      prePadMs: 100,
      postPadMs: 120,
      mergeGapMs: 120,
      crossfadeMs: 15,
      useTranscriptWordGaps: false,
    },
  },
];

export const DEFAULT_FILLER_WORDS = [
  'um',
  'uh',
  'er',
  'ah',
  'hmm',
  'hm',
  'mm',
  'uhh',
  'umm',
];
