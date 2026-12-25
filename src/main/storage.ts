import { app, safeStorage } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import {
  AppSettings,
  DEFAULT_FILLER_WORDS,
  PreviousSessionData,
  PreviousSessionSummary,
  ProjectFileData,
  StartupBehavior,
  VadPreset,
} from '../shared/types';
import { getFfmpegPath, getFfprobePath } from './ffmpeg';
import { getPortableState } from './portable';
import {
  clearPreviousSession as clearPreviousSessionInDir,
  getPreviousSessionSummary as getPreviousSessionSummaryInDir,
  loadPreviousSession as loadPreviousSessionInDir,
  normalizeStartupBehavior,
  savePreviousSession as savePreviousSessionInDir,
  savePreviousSessionSync as savePreviousSessionSyncInDir,
} from './sessionStore';

interface PersistedSettings {
  customPresets: VadPreset[];
  defaultFillerWords: string[];
  lastModel: string;
  theme: 'dark' | 'light';
  startupBehavior: StartupBehavior;
}

interface PersistedSecrets {
  encryptedApiKeyBase64?: string;
  plainApiKey?: string;
}

function getUserDataPath(fileName: string): string {
  return path.join(app.getPath('userData'), fileName);
}

function readJsonFile<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

function writeJsonFile(filePath: string, data: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
}

const DEFAULT_PERSISTED_SETTINGS: PersistedSettings = {
  customPresets: [],
  defaultFillerWords: [...DEFAULT_FILLER_WORDS],
  lastModel: 'openai/whisper-large-v3-turbo',
  theme: 'dark',
  startupBehavior: 'restore-prompt',
};

export function loadPersistedSettings(): PersistedSettings {
  const loaded = readJsonFile<Partial<PersistedSettings>>(
    getUserDataPath('settings.json'),
    {}
  );
  return {
    customPresets: Array.isArray(loaded.customPresets) ? loaded.customPresets : [],
    defaultFillerWords:
      Array.isArray(loaded.defaultFillerWords) && loaded.defaultFillerWords.length > 0
        ? loaded.defaultFillerWords
        : [...DEFAULT_FILLER_WORDS],
    lastModel: loaded.lastModel || DEFAULT_PERSISTED_SETTINGS.lastModel,
    theme: loaded.theme === 'light' ? 'light' : 'dark',
    startupBehavior: normalizeStartupBehavior(loaded.startupBehavior),
  };
}

export function savePersistedSettings(patch: Partial<PersistedSettings>): PersistedSettings {
  const current = loadPersistedSettings();
  const next: PersistedSettings = { ...current, ...patch };
  writeJsonFile(getUserDataPath('settings.json'), next);
  return next;
}

export function getStoredApiKey(): { key: string | null; source: 'stored' | 'env' | 'none' } {
  const secrets = readJsonFile<PersistedSecrets>(getUserDataPath('secrets.json'), {});

  if (secrets.encryptedApiKeyBase64 && safeStorage.isEncryptionAvailable()) {
    try {
      const buf = Buffer.from(secrets.encryptedApiKeyBase64, 'base64');
      const key = safeStorage.decryptString(buf).trim();
      if (key) return { key, source: 'stored' };
    } catch {
      // fall through
    }
  }

  if (secrets.plainApiKey && secrets.plainApiKey.trim()) {
    return { key: secrets.plainApiKey.trim(), source: 'stored' };
  }

  const envKey = process.env.OPENROUTER_API_KEY?.trim();
  if (envKey) {
    return { key: envKey, source: 'env' };
  }

  return { key: null, source: 'none' };
}

export function setStoredApiKey(apiKey: string): void {
  const trimmed = apiKey.trim();
  const filePath = getUserDataPath('secrets.json');

  if (!trimmed) {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    return;
  }

  if (safeStorage.isEncryptionAvailable()) {
    const encrypted = safeStorage.encryptString(trimmed).toString('base64');
    writeJsonFile(filePath, { encryptedApiKeyBase64: encrypted } satisfies PersistedSecrets);
  } else {
    writeJsonFile(filePath, { plainApiKey: trimmed } satisfies PersistedSecrets);
  }
}

export function getAppSettings(): AppSettings {
  const persisted = loadPersistedSettings();
  const api = getStoredApiKey();
  const portable = getPortableState();
  return {
    hasApiKey: Boolean(api.key),
    apiKeySource: api.source,
    ffmpegPath: getFfmpegPath(),
    ffprobePath: getFfprobePath(),
    isPortable: portable.isPortable,
    dataDir: portable.dataDir ?? app.getPath('userData'),
    customPresets: persisted.customPresets,
    defaultFillerWords: persisted.defaultFillerWords,
    lastModel: persisted.lastModel,
    theme: persisted.theme,
    startupBehavior: persisted.startupBehavior,
  };
}

export function getPreviousSessionSummary(): PreviousSessionSummary | null {
  return getPreviousSessionSummaryInDir(app.getPath('userData'));
}

export async function loadPreviousSession(): Promise<PreviousSessionData | null> {
  return loadPreviousSessionInDir(app.getPath('userData'));
}

export async function savePreviousSession(
  data: PreviousSessionData
): Promise<PreviousSessionSummary> {
  return savePreviousSessionInDir(app.getPath('userData'), data);
}

export function savePreviousSessionSync(
  data: PreviousSessionData
): PreviousSessionSummary {
  return savePreviousSessionSyncInDir(app.getPath('userData'), data);
}

export async function clearPreviousSession(): Promise<void> {
  return clearPreviousSessionInDir(app.getPath('userData'));
}

export async function saveProjectFile(filePath: string, data: ProjectFileData): Promise<void> {
  const json = JSON.stringify(data);
  const gzipped = zlib.gzipSync(Buffer.from(json, 'utf8'), { level: 6 });
  await fs.promises.writeFile(filePath, gzipped);
}

export async function loadProjectFile(filePath: string): Promise<ProjectFileData> {
  const buf = await fs.promises.readFile(filePath);
  let text: string;
  // Support both gzipped .ttrim and plain JSON
  if (buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b) {
    text = zlib.gunzipSync(buf).toString('utf8');
  } else {
    text = buf.toString('utf8');
  }
  const parsed = JSON.parse(text) as ProjectFileData;
  if (!parsed || parsed.version !== 1 || !parsed.sourceFilePath) {
    throw new Error('Invalid or unsupported .ttrim project file.');
  }
  return parsed;
}
