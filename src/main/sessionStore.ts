import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import zlib from 'node:zlib';
import {
  PreviousSessionData,
  PreviousSessionSummary,
  StartupBehavior,
} from '../shared/types';

const gzipAsync = promisify(zlib.gzip);
const gunzipAsync = promisify(zlib.gunzip);

export const LAST_SESSION_DATA_FILE = 'last-session.ttrim';
export const LAST_SESSION_META_FILE = 'last-session-meta.json';

interface StoredSessionMeta {
  version: 1;
  savedAt: string;
  sourceFilePath: string;
  sourceFileName: string;
  projectPath: string | null;
  hasTranscript: boolean;
  wordCount: number;
  manualOverrideCount: number;
  duration: number;
}

export function normalizeStartupBehavior(value: unknown): StartupBehavior {
  return value === 'clean-canvas' ? 'clean-canvas' : 'restore-prompt';
}

function buildSessionMeta(data: PreviousSessionData): StoredSessionMeta {
  const { project, projectPath } = data;
  const words = project.transcript?.words ?? [];
  const duration =
    project.waveform?.duration ??
    project.vadAnalysis?.totalDuration ??
    0;

  return {
    version: 1,
    savedAt: project.savedAt || new Date().toISOString(),
    sourceFilePath: project.sourceFilePath,
    sourceFileName: project.sourceFileName || path.basename(project.sourceFilePath),
    projectPath: projectPath ?? null,
    hasTranscript: words.length > 0,
    wordCount: words.length,
    manualOverrideCount: Array.isArray(project.manualOverrides)
      ? project.manualOverrides.length
      : 0,
    duration,
  };
}

function toSummary(meta: StoredSessionMeta): PreviousSessionSummary {
  return {
    savedAt: meta.savedAt,
    sourceFilePath: meta.sourceFilePath,
    sourceFileName: meta.sourceFileName,
    projectPath: meta.projectPath ?? null,
    sourceExists: Boolean(meta.sourceFilePath && fs.existsSync(meta.sourceFilePath)),
    hasTranscript: Boolean(meta.hasTranscript),
    wordCount: typeof meta.wordCount === 'number' ? meta.wordCount : 0,
    manualOverrideCount:
      typeof meta.manualOverrideCount === 'number' ? meta.manualOverrideCount : 0,
    duration: typeof meta.duration === 'number' ? meta.duration : 0,
  };
}

async function atomicWriteFile(filePath: string, content: Buffer | string): Promise<void> {
  await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  await fs.promises.writeFile(tmpPath, content);
  try {
    await fs.promises.rename(tmpPath, filePath);
  } catch {
    // On Windows rename over an existing file can occasionally fail if locked briefly
    await fs.promises.writeFile(filePath, content);
    await fs.promises.unlink(tmpPath).catch(() => {});
  }
}

function atomicWriteFileSync(filePath: string, content: Buffer | string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, content);
  try {
    fs.renameSync(tmpPath, filePath);
  } catch {
    fs.writeFileSync(filePath, content);
    try {
      fs.unlinkSync(tmpPath);
    } catch {
      // ignore cleanup error
    }
  }
}

export async function savePreviousSession(
  userDataDir: string,
  data: PreviousSessionData
): Promise<PreviousSessionSummary> {
  const dataPath = path.join(userDataDir, LAST_SESSION_DATA_FILE);
  const metaPath = path.join(userDataDir, LAST_SESSION_META_FILE);

  const meta = buildSessionMeta(data);
  const json = JSON.stringify(data);
  const gzipped = await gzipAsync(Buffer.from(json, 'utf8'), { level: 4 });

  await atomicWriteFile(dataPath, gzipped);
  await atomicWriteFile(metaPath, JSON.stringify(meta, null, 2));

  return toSummary(meta);
}

export function savePreviousSessionSync(
  userDataDir: string,
  data: PreviousSessionData
): PreviousSessionSummary {
  const dataPath = path.join(userDataDir, LAST_SESSION_DATA_FILE);
  const metaPath = path.join(userDataDir, LAST_SESSION_META_FILE);

  const meta = buildSessionMeta(data);
  const json = JSON.stringify(data);
  const gzipped = zlib.gzipSync(Buffer.from(json, 'utf8'), { level: 4 });

  atomicWriteFileSync(dataPath, gzipped);
  atomicWriteFileSync(metaPath, JSON.stringify(meta, null, 2));

  return toSummary(meta);
}

export function getPreviousSessionSummary(
  userDataDir: string
): PreviousSessionSummary | null {
  const dataPath = path.join(userDataDir, LAST_SESSION_DATA_FILE);
  const metaPath = path.join(userDataDir, LAST_SESSION_META_FILE);

  if (!fs.existsSync(dataPath) || !fs.existsSync(metaPath)) {
    return null;
  }

  try {
    const raw = fs.readFileSync(metaPath, 'utf8');
    const meta = JSON.parse(raw) as Partial<StoredSessionMeta>;
    if (!meta || meta.version !== 1 || !meta.sourceFilePath) {
      return null;
    }
    return toSummary({
      version: 1,
      savedAt: typeof meta.savedAt === 'string' ? meta.savedAt : '',
      sourceFilePath: meta.sourceFilePath,
      sourceFileName:
        typeof meta.sourceFileName === 'string' && meta.sourceFileName
          ? meta.sourceFileName
          : path.basename(meta.sourceFilePath),
      projectPath: typeof meta.projectPath === 'string' ? meta.projectPath : null,
      hasTranscript: Boolean(meta.hasTranscript),
      wordCount: typeof meta.wordCount === 'number' ? meta.wordCount : 0,
      manualOverrideCount:
        typeof meta.manualOverrideCount === 'number' ? meta.manualOverrideCount : 0,
      duration: typeof meta.duration === 'number' ? meta.duration : 0,
    });
  } catch {
    return null;
  }
}

export async function loadPreviousSession(
  userDataDir: string
): Promise<PreviousSessionData | null> {
  const dataPath = path.join(userDataDir, LAST_SESSION_DATA_FILE);
  if (!fs.existsSync(dataPath)) {
    return null;
  }

  try {
    const buf = await fs.promises.readFile(dataPath);
    let text: string;
    if (buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b) {
      text = (await gunzipAsync(buf)).toString('utf8');
    } else {
      text = buf.toString('utf8');
    }
    const parsed = JSON.parse(text) as Partial<PreviousSessionData>;
    if (
      !parsed ||
      parsed.version !== 1 ||
      !parsed.project ||
      parsed.project.version !== 1 ||
      !parsed.project.sourceFilePath
    ) {
      return null;
    }
    return {
      version: 1,
      projectPath: typeof parsed.projectPath === 'string' ? parsed.projectPath : null,
      project: parsed.project,
    };
  } catch {
    return null;
  }
}

export async function clearPreviousSession(userDataDir: string): Promise<void> {
  const dataPath = path.join(userDataDir, LAST_SESSION_DATA_FILE);
  const metaPath = path.join(userDataDir, LAST_SESSION_META_FILE);
  await Promise.all([
    fs.promises.unlink(dataPath).catch(() => {}),
    fs.promises.unlink(metaPath).catch(() => {}),
  ]);
}
