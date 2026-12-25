import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  clearPreviousSession,
  getPreviousSessionSummary,
  LAST_SESSION_DATA_FILE,
  LAST_SESSION_META_FILE,
  loadPreviousSession,
  normalizeStartupBehavior,
  savePreviousSession,
  savePreviousSessionSync,
} from '../src/main/sessionStore';
import { DEFAULT_FILLER_WORDS, DEFAULT_VAD_CONFIG, PreviousSessionData } from '@shared/types';

describe('normalizeStartupBehavior', () => {
  it('defaults unknown or missing values to restore-prompt', () => {
    expect(normalizeStartupBehavior(undefined)).toBe('restore-prompt');
    expect(normalizeStartupBehavior(null)).toBe('restore-prompt');
    expect(normalizeStartupBehavior('restore-prompt')).toBe('restore-prompt');
    expect(normalizeStartupBehavior('unexpected')).toBe('restore-prompt');
  });

  it('preserves clean-canvas when explicitly selected', () => {
    expect(normalizeStartupBehavior('clean-canvas')).toBe('clean-canvas');
  });
});

describe('sessionStore', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const d of tempDirs.splice(0)) {
      fs.rmSync(d, { recursive: true, force: true });
    }
  });

  function makeTempDir(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ttrim-session-test-'));
    tempDirs.push(dir);
    return dir;
  }

  function makeSession(sourceFilePath: string, projectPath: string | null = null): PreviousSessionData {
    return {
      version: 1,
      projectPath,
      project: {
        version: 1,
        savedAt: '2026-12-25T11:15:00.000Z',
        sourceFilePath,
        sourceFileName: path.basename(sourceFilePath),
        vadConfig: { ...DEFAULT_VAD_CONFIG, minSilenceMs: 320 },
        manualOverrides: [
          { id: 'cut-1', start: 1.2, end: 2.4, action: 'cut', reason: 'word' },
        ],
        vadAnalysis: {
          sampleRate: 16000,
          frameSamples: 512,
          hopSec: 0.032,
          totalDuration: 42.5,
          probabilities: [0.1, 0.8, 0.9],
        },
        waveform: {
          duration: 42.5,
          samplesPerSecond: 100,
          peaks: [0.2, 0.7, 0.4],
        },
        transcript: {
          model: 'openai/whisper-large-v3-turbo',
          diarized: false,
          estimatedWordTimings: false,
          createdAt: '2026-12-25T11:14:00.000Z',
          words: [
            { id: 'w1', text: 'hello', editedText: 'Hello', start: 0.2, end: 0.6 },
            { id: 'w2', text: 'world', start: 0.7, end: 1.1 },
          ],
          segments: [{ id: 's1', start: 0.2, end: 1.1, text: 'hello world' }],
        },
        fillerWords: [...DEFAULT_FILLER_WORDS],
        transcribeOptions: {
          model: 'openai/whisper-large-v3-turbo',
          language: 'auto',
          diarize: false,
        },
      },
    };
  }

  it('returns null when no previous session has been saved', async () => {
    const dir = makeTempDir();
    expect(getPreviousSessionSummary(dir)).toBeNull();
    expect(await loadPreviousSession(dir)).toBeNull();
  });

  it('saves and loads a previous session asynchronously with accurate summary metadata', async () => {
    const dir = makeTempDir();
    const audioPath = path.join(dir, 'interview.wav');
    fs.writeFileSync(audioPath, 'fake-audio', 'utf8');
    const projectPath = path.join(dir, 'interview.ttrim');

    const input = makeSession(audioPath, projectPath);
    const savedSummary = await savePreviousSession(dir, input);

    expect(savedSummary).toEqual({
      savedAt: '2026-12-25T11:15:00.000Z',
      sourceFilePath: audioPath,
      sourceFileName: 'interview.wav',
      projectPath,
      sourceExists: true,
      hasTranscript: true,
      wordCount: 2,
      manualOverrideCount: 1,
      duration: 42.5,
    });

    expect(getPreviousSessionSummary(dir)).toEqual(savedSummary);

    const loaded = await loadPreviousSession(dir);
    expect(loaded).toEqual(input);
  });

  it('supports synchronous flush for beforeunload and detects missing source files', async () => {
    const dir = makeTempDir();
    const audioPath = path.join(dir, 'removed.mp3');
    fs.writeFileSync(audioPath, 'fake-audio', 'utf8');

    const input = makeSession(audioPath, null);
    savePreviousSessionSync(dir, input);

    expect(getPreviousSessionSummary(dir)?.sourceExists).toBe(true);

    fs.unlinkSync(audioPath);
    expect(getPreviousSessionSummary(dir)?.sourceExists).toBe(false);

    const loaded = await loadPreviousSession(dir);
    expect(loaded?.project.sourceFilePath).toBe(audioPath);
  });

  it('clears both data and metadata files cleanly', async () => {
    const dir = makeTempDir();
    const audioPath = path.join(dir, 'clip.wav');
    fs.writeFileSync(audioPath, 'fake-audio', 'utf8');

    await savePreviousSession(dir, makeSession(audioPath));
    expect(fs.existsSync(path.join(dir, LAST_SESSION_DATA_FILE))).toBe(true);
    expect(fs.existsSync(path.join(dir, LAST_SESSION_META_FILE))).toBe(true);

    await clearPreviousSession(dir);
    expect(getPreviousSessionSummary(dir)).toBeNull();
    expect(await loadPreviousSession(dir)).toBeNull();
  });

  it('handles corrupted session files gracefully by returning null', async () => {
    const dir = makeTempDir();
    fs.writeFileSync(path.join(dir, LAST_SESSION_DATA_FILE), 'not-valid-gzip-or-json', 'utf8');
    fs.writeFileSync(path.join(dir, LAST_SESSION_META_FILE), '{broken-json', 'utf8');

    expect(getPreviousSessionSummary(dir)).toBeNull();
    expect(await loadPreviousSession(dir)).toBeNull();
  });
});
