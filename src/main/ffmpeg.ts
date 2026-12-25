import { execFile, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  AudioExportFormat,
  ExportOptions,
  ExportProgress,
  MediaInfo,
  TimeInterval,
  WaveformData,
} from '../shared/types';
import { computeTrimmedDuration, effectiveCrossfadeSec } from '../shared/timelineEngine';
import { getPortableState } from './portable';

const execFileAsync = promisify(execFile);

let cachedFfmpegPath: string | null | undefined;
let cachedFfprobePath: string | null | undefined;

function findExecutable(name: 'ffmpeg' | 'ffprobe'): string | null {
  const exe = process.platform === 'win32' ? `${name}.exe` : name;
  const candidates: string[] = [];

  if (process.resourcesPath) {
    candidates.push(path.join(process.resourcesPath, 'bin', exe));
  }

  // Dev / unpackaged local bundled binaries
  candidates.push(path.join(__dirname, '..', 'resources', 'bin', exe));

  const pathEnv = process.env.PATH || '';
  for (const dir of pathEnv.split(path.delimiter)) {
    if (dir) candidates.push(path.join(dir, exe));
  }

  if (process.platform === 'win32') {
    candidates.push(
      path.join('C:\\ProgramData\\chocolatey\\bin', exe),
      path.join('C:\\ffmpeg\\bin', exe),
      path.join(os.homedir(), 'scoop', 'shims', exe)
    );
  }

  for (const c of candidates) {
    try {
      if (fs.existsSync(c)) return c;
    } catch {
      // ignore
    }
  }
  return null;
}

export function getFfmpegPath(): string | null {
  if (cachedFfmpegPath === undefined) {
    cachedFfmpegPath = findExecutable('ffmpeg');
  }
  return cachedFfmpegPath;
}

export function getFfprobePath(): string | null {
  if (cachedFfprobePath === undefined) {
    cachedFfprobePath = findExecutable('ffprobe');
  }
  return cachedFfprobePath;
}

export function getCacheDir(): string {
  const portable = getPortableState();
  const dir =
    portable.isPortable && portable.dataDir
      ? path.join(portable.dataDir, 'cache')
      : path.join(os.tmpdir(), 'transcript-trimmer-cache');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export async function probeMedia(filePath: string): Promise<Omit<MediaInfo, 'playbackFilePath' | 'playbackUrl'>> {
  const ffprobe = getFfprobePath();
  if (!ffprobe) {
    throw new Error('ffprobe not found. Please ensure FFmpeg is installed and on PATH.');
  }

  const stat = await fs.promises.stat(filePath);
  const { stdout } = await execFileAsync(ffprobe, [
    '-v',
    'quiet',
    '-print_format',
    'json',
    '-show_format',
    '-show_streams',
    filePath,
  ]);

  const parsed = JSON.parse(stdout) as {
    format?: { duration?: string; format_name?: string };
    streams?: Array<{
      codec_type?: string;
      codec_name?: string;
      sample_rate?: string;
      channels?: number;
      duration?: string;
    }>;
  };

  const streams = parsed.streams ?? [];
  const audioStream = streams.find((s) => s.codec_type === 'audio');
  if (!audioStream) {
    throw new Error('The selected file does not contain an audio track.');
  }

  const hasVideo = streams.some((s) => s.codec_type === 'video');
  const duration = Number(parsed.format?.duration || audioStream.duration || 0);
  if (!Number.isFinite(duration) || duration <= 0) {
    throw new Error('Could not determine audio duration from media file.');
  }

  return {
    filePath,
    fileName: path.basename(filePath),
    duration,
    sampleRate: Number(audioStream.sample_rate || 44100),
    channels: Number(audioStream.channels || 1),
    codec: audioStream.codec_name || 'unknown',
    formatName: parsed.format?.format_name || path.extname(filePath).slice(1),
    hasVideo,
    fileSizeBytes: stat.size,
  };
}

const DIRECT_PLAYABLE_EXTS = new Set(['.wav', '.mp3', '.m4a', '.flac', '.ogg', '.webm']);

/**
 * Ensures we have a cleanly seekable audio file for Chromium HTMLAudioElement playback.
 * Video files or unsupported formats (.wma, .mkv, .mov, .avi, etc.) are extracted to a cached temp audio file.
 */
export async function ensurePlaybackFile(
  filePath: string,
  hasVideo: boolean,
  duration: number
): Promise<string> {
  const ext = path.extname(filePath).toLowerCase();
  if (!hasVideo && DIRECT_PLAYABLE_EXTS.has(ext)) {
    return filePath;
  }

  const ffmpeg = getFfmpegPath();
  if (!ffmpeg) {
    throw new Error('ffmpeg not found. Please ensure FFmpeg is installed and on PATH.');
  }

  const stat = await fs.promises.stat(filePath);
  const hash = crypto
    .createHash('sha1')
    .update(`${filePath}|${stat.size}|${stat.mtimeMs}`)
    .digest('hex')
    .slice(0, 16);

  // Use PCM WAV for <= 25 min (sample-exact instant seek), M4A AAC for very long files
  const useWav = duration <= 1500;
  const outExt = useWav ? '.wav' : '.m4a';
  const outPath = path.join(getCacheDir(), `playback-${hash}${outExt}`);

  if (fs.existsSync(outPath)) {
    return outPath;
  }

  const args = useWav
    ? ['-y', '-v', 'error', '-i', filePath, '-vn', '-c:a', 'pcm_s16le', '-ar', '44100', outPath]
    : ['-y', '-v', 'error', '-i', filePath, '-vn', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', outPath];

  await execFileAsync(ffmpeg, args, { maxBuffer: 10 * 1024 * 1024 });
  return outPath;
}

/**
 * Decode any media file's audio track to 16 kHz mono Float32 PCM in memory for Silero VAD & waveform extraction.
 */
export function decodeToPcm16kMono(filePath: string): Promise<Float32Array> {
  const ffmpeg = getFfmpegPath();
  if (!ffmpeg) {
    return Promise.reject(new Error('ffmpeg not found. Please ensure FFmpeg is installed and on PATH.'));
  }

  return new Promise((resolve, reject) => {
    const child = spawn(
      ffmpeg,
      [
        '-v',
        'error',
        '-i',
        filePath,
        '-vn',
        '-ac',
        '1',
        '-ar',
        '16000',
        '-f',
        'f32le',
        'pipe:1',
      ],
      { stdio: ['ignore', 'pipe', 'pipe'] }
    );

    const chunks: Buffer[] = [];
    let stderr = '';

    child.stdout.on('data', (d: Buffer) => chunks.push(d));
    child.stderr.on('data', (d: Buffer) => {
      stderr += d.toString();
    });

    child.on('error', reject);
    child.on('close', (code) => {
      if (code !== 0) {
        reject(new Error(`FFmpeg PCM decode failed (code ${code}): ${stderr.trim()}`));
        return;
      }
      const totalBuf = Buffer.concat(chunks);
      const sampleCount = Math.floor(totalBuf.byteLength / 4);
      const aligned = new ArrayBuffer(sampleCount * 4);
      new Uint8Array(aligned).set(totalBuf.subarray(0, sampleCount * 4));
      resolve(new Float32Array(aligned));
    });
  });
}

/**
 * Compute normalized [0, 1] peak waveform data from 16kHz PCM.
 */
export function computeWaveformPeaks(
  pcm: Float32Array,
  sampleRate: number,
  duration: number
): WaveformData {
  // Aim for ~80 buckets/sec, clamped to [1500, 48000] buckets for sharp zoom + small .ttrim files
  const targetBuckets = Math.max(1500, Math.min(48000, Math.round(duration * 80)));
  const peaks: number[] = new Array(targetBuckets);
  const samplesPerBucket = pcm.length / targetBuckets;

  let globalMax = 0.001;
  for (let b = 0; b < targetBuckets; b++) {
    const startIdx = Math.floor(b * samplesPerBucket);
    const endIdx = Math.min(pcm.length, Math.max(startIdx + 1, Math.floor((b + 1) * samplesPerBucket)));
    let maxAbs = 0;
    for (let i = startIdx; i < endIdx; i++) {
      const v = Math.abs(pcm[i]);
      if (v > maxAbs) maxAbs = v;
    }
    peaks[b] = maxAbs;
    if (maxAbs > globalMax) globalMax = maxAbs;
  }

  // Soft-normalize so quiet recordings are clearly visible on canvas
  const scale = globalMax < 0.7 ? 0.92 / globalMax : 1;
  for (let b = 0; b < targetBuckets; b++) {
    peaks[b] = Number(Math.min(1, peaks[b] * scale).toFixed(4));
  }

  return {
    duration: duration > 0 ? duration : pcm.length / sampleRate,
    samplesPerSecond: targetBuckets / Math.max(0.01, duration),
    peaks,
  };
}

/**
 * Slice a chunk of audio to a compact 16kHz mono MP3 file for OpenRouter STT upload.
 */
export async function sliceAudioChunkForStt(
  inputPath: string,
  startSec: number,
  endSec: number,
  outPath: string
): Promise<void> {
  const ffmpeg = getFfmpegPath();
  if (!ffmpeg) {
    throw new Error('ffmpeg not found.');
  }

  const duration = Math.max(0.1, endSec - startSec);
  await execFileAsync(
    ffmpeg,
    [
      '-y',
      '-v',
      'error',
      '-ss',
      startSec.toFixed(3),
      '-i',
      inputPath,
      '-t',
      duration.toFixed(3),
      '-vn',
      '-ac',
      '1',
      '-ar',
      '16000',
      '-c:a',
      'libmp3lame',
      '-b:a',
      '64k',
      outPath,
    ],
    { maxBuffer: 10 * 1024 * 1024 }
  );
}

function codecArgsForFormat(format: AudioExportFormat, bitrateKbps?: number): string[] {
  const br = `${bitrateKbps || 192}k`;
  switch (format) {
    case 'wav':
      return ['-c:a', 'pcm_s16le'];
    case 'mp3':
      return ['-c:a', 'libmp3lame', '-b:a', br];
    case 'm4a':
      return ['-c:a', 'aac', '-b:a', br, '-movflags', '+faststart'];
    case 'flac':
      return ['-c:a', 'flac'];
    case 'ogg':
      return ['-c:a', 'libvorbis', '-b:a', br];
  }
}

function buildFilterGraphForIntervals(
  intervals: TimeInterval[],
  crossfadeSec: number,
  normalizeLoudness: boolean,
  targetLufs: number
): { script: string; outputLabel: string } {
  const lines: string[] = [];

  for (let i = 0; i < intervals.length; i++) {
    const iv = intervals[i];
    lines.push(
      `[0:a]atrim=start=${iv.start.toFixed(4)}:end=${iv.end.toFixed(4)},asetpts=PTS-STARTPTS[s${i}]`
    );
  }

  let finalLabel = 's0';
  if (intervals.length > 1) {
    if (crossfadeSec > 0.001) {
      let prevLabel = 's0';
      for (let i = 1; i < intervals.length; i++) {
        const cf = effectiveCrossfadeSec(intervals[i - 1], intervals[i], crossfadeSec);
        const outLabel = i === intervals.length - 1 ? 'joined' : `m${i}`;
        if (cf >= 0.002) {
          lines.push(
            `[${prevLabel}][s${i}]acrossfade=d=${cf.toFixed(4)}:c1=tri:c2=tri[${outLabel}]`
          );
        } else {
          lines.push(`[${prevLabel}][s${i}]concat=n=2:v=0:a=1[${outLabel}]`);
        }
        prevLabel = outLabel;
      }
      finalLabel = prevLabel;
    } else {
      const inputs = intervals.map((_, i) => `[s${i}]`).join('');
      lines.push(`${inputs}concat=n=${intervals.length}:v=0:a=1[joined]`);
      finalLabel = 'joined';
    }
  }

  if (normalizeLoudness) {
    lines.push(
      `[${finalLabel}]loudnorm=I=${targetLufs}:TP=-1.5:LRA=11[outa]`
    );
    finalLabel = 'outa';
  }

  return { script: lines.join(';\n'), outputLabel: finalLabel };
}

function runFfmpegWithProgress(
  ffmpeg: string,
  args: string[],
  expectedDurationSec: number,
  onProgress?: (fraction: number) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpeg, [...args, '-progress', 'pipe:1', '-nostats'], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stderr = '';
    child.stderr.on('data', (d: Buffer) => {
      stderr += d.toString();
    });

    let outBuf = '';
    child.stdout.on('data', (d: Buffer) => {
      outBuf += d.toString();
      const lines = outBuf.split(/\r?\n/);
      outBuf = lines.pop() ?? '';
      for (const line of lines) {
        if (line.startsWith('out_time_us=')) {
          const us = Number(line.slice('out_time_us='.length));
          if (Number.isFinite(us) && expectedDurationSec > 0 && onProgress) {
            onProgress(Math.min(0.99, Math.max(0, us / 1_000_000 / expectedDurationSec)));
          }
        }
      }
    });

    child.on('error', reject);
    child.on('close', (code) => {
      if (code !== 0) {
        reject(new Error(`FFmpeg export failed (code ${code}): ${stderr.slice(-800)}`));
      } else {
        onProgress?.(1);
        resolve();
      }
    });
  });
}

/**
 * Render the trimmed audio with splice crossfades and optional loudness normalization.
 * Automatically batches very large segment counts (>70) into lossless intermediate WAVs
 * so FFmpeg never overflows filter depth or Windows command-line limits.
 */
export async function exportTrimmedAudio(
  inputPath: string,
  keptIntervals: TimeInterval[],
  options: ExportOptions,
  onProgress?: (progress: ExportProgress) => void
): Promise<number> {
  const ffmpeg = getFfmpegPath();
  if (!ffmpeg) {
    throw new Error('ffmpeg not found. Please ensure FFmpeg is installed and on PATH.');
  }
  if (keptIntervals.length === 0) {
    throw new Error('No kept audio segments to export.');
  }

  const crossfadeSec = Math.max(0, options.crossfadeMs) / 1000;
  const targetLufs = options.targetLufs ?? -16;
  const totalOutDuration = computeTrimmedDuration(keptIntervals, crossfadeSec);
  const workDir = fs.mkdtempSync(path.join(getCacheDir(), 'export-'));

  try {
    const BATCH_SIZE = 65;

    if (keptIntervals.length <= BATCH_SIZE) {
      onProgress?.({ percent: 5, message: 'Rendering trimmed audio...' });
      const { script, outputLabel } = buildFilterGraphForIntervals(
        keptIntervals,
        crossfadeSec,
        options.normalizeLoudness,
        targetLufs
      );
      const scriptPath = path.join(workDir, 'filter.txt');
      await fs.promises.writeFile(scriptPath, script, 'utf8');

      const args = [
        '-y',
        '-v',
        'error',
        '-i',
        inputPath,
        '-filter_complex_script',
        scriptPath,
        '-map',
        `[${outputLabel}]`,
        ...codecArgsForFormat(options.format, options.bitrateKbps),
        options.outputPath,
      ];

      await runFfmpegWithProgress(ffmpeg, args, totalOutDuration, (frac) => {
        onProgress?.({
          percent: Math.round(5 + frac * 90),
          message: `Encoding ${options.format.toUpperCase()} (${Math.round(frac * 100)}%)...`,
        });
      });
    } else {
      // Hierarchical batched export for large jump-cut counts
      const batchFiles: string[] = [];
      const batchDurations: number[] = [];
      const batchCount = Math.ceil(keptIntervals.length / BATCH_SIZE);

      for (let b = 0; b < batchCount; b++) {
        const slice = keptIntervals.slice(b * BATCH_SIZE, (b + 1) * BATCH_SIZE);
        const batchOut = path.join(workDir, `batch-${b}.wav`);
        const batchDur = computeTrimmedDuration(slice, crossfadeSec);

        const { script, outputLabel } = buildFilterGraphForIntervals(
          slice,
          crossfadeSec,
          false,
          targetLufs
        );
        const scriptPath = path.join(workDir, `filter-${b}.txt`);
        await fs.promises.writeFile(scriptPath, script, 'utf8');

        onProgress?.({
          percent: Math.round((b / (batchCount + 1)) * 80),
          message: `Rendering segment batch ${b + 1} of ${batchCount}...`,
        });

        await runFfmpegWithProgress(
          ffmpeg,
          [
            '-y',
            '-v',
            'error',
            '-i',
            inputPath,
            '-filter_complex_script',
            scriptPath,
            '-map',
            `[${outputLabel}]`,
            '-c:a',
            'pcm_s16le',
            batchOut,
          ],
          batchDur
        );

        batchFiles.push(batchOut);
        batchDurations.push(batchDur);
      }

      // Join batch WAVs with crossfades + optional loudnorm + final codec
      const joinLines: string[] = [];
      let prev = '0:a';
      for (let i = 1; i < batchFiles.length; i++) {
        const outLbl = i === batchFiles.length - 1 ? 'joined' : `j${i}`;
        const cf = Math.min(crossfadeSec, batchDurations[i - 1] * 0.4, batchDurations[i] * 0.4);
        if (cf >= 0.002) {
          joinLines.push(`[${prev}][${i}:a]acrossfade=d=${cf.toFixed(4)}:c1=tri:c2=tri[${outLbl}]`);
        } else {
          joinLines.push(`[${prev}][${i}:a]concat=n=2:v=0:a=1[${outLbl}]`);
        }
        prev = outLbl;
      }

      let finalLabel = prev;
      if (options.normalizeLoudness) {
        joinLines.push(`[${finalLabel}]loudnorm=I=${targetLufs}:TP=-1.5:LRA=11[outa]`);
        finalLabel = 'outa';
      }

      const joinScriptPath = path.join(workDir, 'join.txt');
      await fs.promises.writeFile(joinScriptPath, joinLines.join(';\n'), 'utf8');

      const inputArgs = batchFiles.flatMap((f) => ['-i', f]);
      await runFfmpegWithProgress(
        ffmpeg,
        [
          '-y',
          '-v',
          'error',
          ...inputArgs,
          '-filter_complex_script',
          joinScriptPath,
          '-map',
          `[${finalLabel}]`,
          ...codecArgsForFormat(options.format, options.bitrateKbps),
          options.outputPath,
        ],
        totalOutDuration,
        (frac) => {
          onProgress?.({
            percent: Math.round(80 + frac * 18),
            message: `Finalizing ${options.format.toUpperCase()} (${Math.round(frac * 100)}%)...`,
          });
        }
      );
    }

    onProgress?.({ percent: 100, message: 'Export complete.' });
    return totalOutDuration;
  } finally {
    try {
      fs.rmSync(workDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup error
    }
  }
}
