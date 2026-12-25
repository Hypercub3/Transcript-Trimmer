import { app, BrowserWindow, dialog, ipcMain, Menu, protocol, shell } from 'electron';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { Worker } from 'node:worker_threads';
import {
  ExportOptions,
  ExportResult,
  MediaInfo,
  PreviousSessionData,
  ProjectFileData,
  TimeInterval,
  TranscribeOptions,
  TranscriptData,
  VadAnalysisData,
} from '../shared/types';
import {
  computeRetimedWords,
  generateRetimedJson,
  generateRetimedSrt,
  generateRetimedTxt,
  generateRetimedVtt,
} from '../shared/timelineEngine';
import {
  computeWaveformPeaks,
  decodeToPcm16kMono,
  ensurePlaybackFile,
  exportTrimmedAudio,
  probeMedia,
} from './ffmpeg';
import { listOpenRouterSttModels, transcribeWithOpenRouter } from './openrouter';
import {
  clearPreviousSession,
  getAppSettings,
  getPreviousSessionSummary,
  getStoredApiKey,
  loadPreviousSession,
  loadProjectFile,
  savePersistedSettings,
  savePreviousSession,
  savePreviousSessionSync,
  saveProjectFile,
  setStoredApiKey,
} from './storage';
import { configurePortablePaths } from './portable';

// Redirect userData/sessionData/logs into local portable data directory before app is ready
configurePortablePaths(app);

// Register custom streamable media protocol before app ready
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'ttrim-media',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true,
    },
  },
]);

let mainWindow: BrowserWindow | null = null;
const mediaTokenMap = new Map<string, string>();

function registerPlaybackUrl(playbackFilePath: string): string {
  const token = crypto.randomBytes(12).toString('hex');
  mediaTokenMap.set(token, playbackFilePath);
  return `ttrim-media://media/${token}`;
}

function getMimeType(filePath: string): string {
  switch (path.extname(filePath).toLowerCase()) {
    case '.wav':
      return 'audio/wav';
    case '.mp3':
      return 'audio/mpeg';
    case '.m4a':
    case '.aac':
      return 'audio/mp4';
    case '.flac':
      return 'audio/flac';
    case '.ogg':
      return 'audio/ogg';
    case '.webm':
      return 'audio/webm';
    default:
      return 'application/octet-stream';
  }
}

function resolveSileroModelPath(): string {
  const candidates = [
    path.join(process.resourcesPath || '', 'models', 'silero_vad.onnx'),
    path.join(app.getAppPath(), 'resources', 'models', 'silero_vad.onnx'),
    path.join(__dirname, '..', 'resources', 'models', 'silero_vad.onnx'),
  ];
  for (const c of candidates) {
    if (c && fs.existsSync(c)) return c;
  }
  throw new Error(
    `Silero VAD ONNX model not found. Checked: ${candidates.join(', ')}`
  );
}

function resolveVadWorkerPath(): string {
  const candidate = path.join(__dirname, 'vadWorker.js');
  // Node worker_threads cannot reliably load native addons (onnxruntime-node) from inside app.asar;
  // prefer the asarUnpack copy when running from a packaged ASAR archive.
  if (candidate.includes(`app.asar${path.sep}`) || candidate.includes('app.asar/')) {
    const unpacked = candidate.replace('app.asar', 'app.asar.unpacked');
    if (fs.existsSync(unpacked)) {
      return unpacked;
    }
  }
  return candidate;
}

function runVadInWorker(
  pcm: Float32Array,
  sampleRate: number,
  totalDuration: number,
  onProgress: (percent: number) => void
): Promise<VadAnalysisData> {
  const modelPath = resolveSileroModelPath();
  const workerPath = resolveVadWorkerPath();

  return new Promise((resolve, reject) => {
    // Copy into dedicated ArrayBuffer for clean transfer to worker
    const copy = new Float32Array(pcm.length);
    copy.set(pcm);

    const worker = new Worker(workerPath, {
      workerData: {
        modelPath,
        pcmBuffer: copy.buffer,
        sampleRate,
        totalDuration,
      },
      transferList: [copy.buffer],
    });

    worker.on('message', (msg: { type: string; percent?: number; data?: VadAnalysisData; error?: string }) => {
      if (msg.type === 'progress' && typeof msg.percent === 'number') {
        onProgress(msg.percent);
      } else if (msg.type === 'done' && msg.data) {
        resolve(msg.data);
      } else if (msg.type === 'error') {
        reject(new Error(msg.error || 'Silero VAD worker failed.'));
      }
    });

    worker.on('error', reject);
    worker.on('exit', (code) => {
      if (code !== 0) {
        reject(new Error(`Silero VAD worker exited with code ${code}`));
      }
    });
  });
}

function sendMenuAction(action: string): void {
  mainWindow?.webContents.send('menu:action', action);
}

function buildAppMenu(): void {
  const template: Electron.MenuItemConstructorOptions[] = [
    {
      label: 'File',
      submenu: [
        { label: 'Open Audio / Video...', accelerator: 'CmdOrCtrl+O', click: () => sendMenuAction('open-media') },
        { label: 'Open Project (.ttrim)...', accelerator: 'CmdOrCtrl+Shift+O', click: () => sendMenuAction('open-project') },
        { label: 'Restore Previous Project', click: () => sendMenuAction('restore-previous') },
        { label: 'Save Project (.ttrim)', accelerator: 'CmdOrCtrl+S', click: () => sendMenuAction('save-project') },
        { type: 'separator' },
        { label: 'Export Trimmed Audio & Transcripts...', accelerator: 'CmdOrCtrl+E', click: () => sendMenuAction('export') },
        { type: 'separator' },
        { label: 'Settings...', accelerator: 'CmdOrCtrl+,', click: () => sendMenuAction('settings') },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { label: 'Undo', accelerator: 'CmdOrCtrl+Z', click: () => sendMenuAction('undo') },
        { label: 'Redo', accelerator: 'CmdOrCtrl+Y', click: () => sendMenuAction('redo') },
        { type: 'separator' },
        { label: 'Find in Transcript', accelerator: 'CmdOrCtrl+F', click: () => sendMenuAction('find') },
        { label: 'Transcribe with OpenRouter', accelerator: 'CmdOrCtrl+T', click: () => sendMenuAction('transcribe') },
      ],
    },
    {
      label: 'View',
      submenu: [
        { label: 'Inline / Markup View', accelerator: 'CmdOrCtrl+1', click: () => sendMenuAction('view-inline') },
        { label: 'Clean Edited View', accelerator: 'CmdOrCtrl+2', click: () => sendMenuAction('view-clean') },
        { label: 'Side-by-Side Diff View', accelerator: 'CmdOrCtrl+3', click: () => sendMenuAction('view-diff') },
        { type: 'separator' },
        { label: 'Toggle Theme', accelerator: 'CmdOrCtrl+Shift+L', click: () => sendMenuAction('toggle-theme') },
        { type: 'separator' },
        { role: 'reload' },
        { role: 'toggleDevTools' },
      ],
    },
    {
      label: 'Help',
      submenu: [
        { label: 'Keyboard Shortcuts...', accelerator: 'CmdOrCtrl+/', click: () => sendMenuAction('shortcuts') },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function resolveIconPath(): string | undefined {
  const candidates = [
    path.join(process.resourcesPath || '', 'icon.ico'),
    path.join(app.getAppPath(), 'resources', 'icon.ico'),
    path.join(__dirname, '..', 'resources', 'icon.ico'),
  ];
  return candidates.find((c) => c && fs.existsSync(c));
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1460,
    height: 920,
    minWidth: 1080,
    minHeight: 700,
    title: 'Transcript Trimmer',
    icon: resolveIconPath(),
    backgroundColor: '#0e1116',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  // If a media or .ttrim file was dragged onto Transcript Trimmer.exe, open it automatically
  const startupFile = process.argv
    .slice(1)
    .find((arg) => arg && !arg.startsWith('-') && arg !== '.' && fs.existsSync(arg) && fs.statSync(arg).isFile());
  if (startupFile) {
    mainWindow.webContents.once('did-finish-load', () => {
      mainWindow?.webContents.send('startup:openFile', path.resolve(startupFile));
    });
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  // Handle ttrim-media:// with full HTTP 206 Byte-Range streaming for instant audio seeking
  protocol.handle('ttrim-media', async (request) => {
    const url = new URL(request.url);
    const token = url.pathname.replace(/^\/+/, '');
    const filePath = mediaTokenMap.get(token);

    if (!filePath || !fs.existsSync(filePath)) {
      return new Response('Media file not found', { status: 404 });
    }

    const stat = await fs.promises.stat(filePath);
    const totalSize = stat.size;
    const mime = getMimeType(filePath);
    const rangeHeader = request.headers.get('range');

    if (rangeHeader) {
      const match = /bytes=(\d*)-(\d*)/.exec(rangeHeader);
      if (match) {
        const start = match[1] ? parseInt(match[1], 10) : 0;
        const end = match[2] ? Math.min(totalSize - 1, parseInt(match[2], 10)) : totalSize - 1;
        if (start >= totalSize || end < start) {
          return new Response(null, {
            status: 416,
            headers: { 'Content-Range': `bytes */${totalSize}` },
          });
        }
        const chunkSize = end - start + 1;
        const nodeStream = fs.createReadStream(filePath, { start, end });
        const webStream = Readable.toWeb(nodeStream) as ReadableStream;
        return new Response(webStream, {
          status: 206,
          headers: {
            'Content-Type': mime,
            'Content-Length': String(chunkSize),
            'Content-Range': `bytes ${start}-${end}/${totalSize}`,
            'Accept-Ranges': 'bytes',
          },
        });
      }
    }

    const nodeStream = fs.createReadStream(filePath);
    const webStream = Readable.toWeb(nodeStream) as ReadableStream;
    return new Response(webStream, {
      status: 200,
      headers: {
        'Content-Type': mime,
        'Content-Length': String(totalSize),
        'Accept-Ranges': 'bytes',
      },
    });
  });

  buildAppMenu();
  registerIpcHandlers();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

function registerIpcHandlers(): void {
  ipcMain.handle('media:openDialog', async () => {
    const res = await dialog.showOpenDialog(mainWindow!, {
      title: 'Open Audio or Video File',
      properties: ['openFile'],
      filters: [
        {
          name: 'Audio & Video Media',
          extensions: [
            'wav', 'mp3', 'm4a', 'flac', 'ogg', 'aac', 'wma', 'opus', 'aiff', 'webm',
            'mp4', 'mkv', 'mov', 'avi', 'wmv',
          ],
        },
        { name: 'All Files', extensions: ['*'] },
      ],
    });
    return res.canceled || res.filePaths.length === 0 ? null : res.filePaths[0];
  });

  ipcMain.handle('media:prepareOnly', async (_evt, filePath: string): Promise<MediaInfo> => {
    const meta = await probeMedia(filePath);
    const playbackFilePath = await ensurePlaybackFile(filePath, meta.hasVideo, meta.duration);
    const playbackUrl = registerPlaybackUrl(playbackFilePath);
    return { ...meta, playbackFilePath, playbackUrl };
  });

  ipcMain.handle('media:load', async (evt, filePath: string) => {
    const sendProg = (percent: number, message: string) => {
      evt.sender.send('vad:progress', { percent, message });
    };

    sendProg(5, 'Inspecting media file...');
    const meta = await probeMedia(filePath);

    sendProg(15, meta.hasVideo ? 'Extracting audio track for playback...' : 'Preparing audio stream...');
    const playbackFilePath = await ensurePlaybackFile(filePath, meta.hasVideo, meta.duration);
    const playbackUrl = registerPlaybackUrl(playbackFilePath);
    const media: MediaInfo = { ...meta, playbackFilePath, playbackUrl };

    sendProg(25, 'Decoding 16 kHz audio for Silero VAD & waveform...');
    const pcm = await decodeToPcm16kMono(filePath);

    sendProg(40, 'Building high-resolution waveform peaks...');
    const waveform = computeWaveformPeaks(pcm, 16000, meta.duration);

    sendProg(45, 'Running Silero neural voice activity detection...');
    const vad = await runVadInWorker(pcm, 16000, meta.duration, (vadPct) => {
      sendProg(45 + Math.round(vadPct * 0.54), `Analyzing speech probability (${vadPct}%)...`);
    });

    sendProg(100, 'Analysis complete.');
    return { media, waveform, vad };
  });

  ipcMain.handle('openrouter:listModels', async () => {
    const { key } = getStoredApiKey();
    return listOpenRouterSttModels(key);
  });

  ipcMain.handle(
    'openrouter:transcribe',
    async (
      evt,
      params: {
        filePath: string;
        duration: number;
        vad: VadAnalysisData | null;
        options: TranscribeOptions;
      }
    ): Promise<TranscriptData> => {
      const { key } = getStoredApiKey();
      if (!key) {
        throw new Error('No OpenRouter API key found. Add it in Settings or set OPENROUTER_API_KEY.');
      }
      savePersistedSettings({ lastModel: params.options.model });
      return transcribeWithOpenRouter(
        params.filePath,
        params.duration,
        params.vad,
        params.options,
        key,
        (prog) => evt.sender.send('transcribe:progress', prog)
      );
    }
  );

  ipcMain.handle('project:saveDialog', async (_evt, defaultName: string) => {
    const res = await dialog.showSaveDialog(mainWindow!, {
      title: 'Save Transcript Trimmer Project',
      defaultPath: defaultName.endsWith('.ttrim') ? defaultName : `${defaultName}.ttrim`,
      filters: [{ name: 'Transcript Trimmer Project', extensions: ['ttrim'] }],
    });
    return res.canceled ? null : res.filePath ?? null;
  });

  ipcMain.handle(
    'project:save',
    async (_evt, params: { filePath: string; data: ProjectFileData }) => {
      await saveProjectFile(params.filePath, params.data);
    }
  );

  ipcMain.handle('project:openDialog', async () => {
    const res = await dialog.showOpenDialog(mainWindow!, {
      title: 'Open Transcript Trimmer Project',
      properties: ['openFile'],
      filters: [{ name: 'Transcript Trimmer Project', extensions: ['ttrim'] }],
    });
    return res.canceled || res.filePaths.length === 0 ? null : res.filePaths[0];
  });

  ipcMain.handle('project:load', async (_evt, filePath: string) => {
    return loadProjectFile(filePath);
  });

  ipcMain.handle('session:getPreviousSummary', () => {
    return getPreviousSessionSummary();
  });

  ipcMain.handle('session:loadPrevious', async () => {
    return loadPreviousSession();
  });

  ipcMain.handle('session:savePrevious', async (_evt, data: PreviousSessionData) => {
    return savePreviousSession(data);
  });

  ipcMain.on('session:savePreviousSync', (evt, data: PreviousSessionData) => {
    try {
      savePreviousSessionSync(data);
      evt.returnValue = true;
    } catch {
      evt.returnValue = false;
    }
  });

  ipcMain.handle('session:clearPrevious', async () => {
    await clearPreviousSession();
  });

  ipcMain.handle(
    'export:choosePath',
    async (_evt, params: { defaultName: string; format: string }) => {
      const ext = params.format.toLowerCase();
      const res = await dialog.showSaveDialog(mainWindow!, {
        title: 'Export Trimmed Audio',
        defaultPath: `${params.defaultName}.${ext}`,
        filters: [{ name: `${ext.toUpperCase()} Audio`, extensions: [ext] }],
      });
      return res.canceled ? null : res.filePath ?? null;
    }
  );

  ipcMain.handle(
    'export:run',
    async (
      evt,
      params: {
        inputPath: string;
        keptIntervals: TimeInterval[];
        options: ExportOptions;
        transcript: TranscriptData | null;
      }
    ): Promise<ExportResult> => {
      const trimmedDuration = await exportTrimmedAudio(
        params.inputPath,
        params.keptIntervals,
        params.options,
        (prog) => evt.sender.send('export:progress', prog)
      );

      const transcriptPaths: string[] = [];
      const basePath = params.options.outputPath.replace(/\.[^.]+$/, '');
      const crossfadeSec = Math.max(0, params.options.crossfadeMs) / 1000;

      if (params.transcript && params.transcript.words.length > 0) {
        const retimed = computeRetimedWords(
          params.transcript.words,
          params.keptIntervals,
          crossfadeSec
        );

        if (params.options.exportTranscripts.txt) {
          const p = `${basePath}.txt`;
          await fs.promises.writeFile(p, generateRetimedTxt(retimed), 'utf8');
          transcriptPaths.push(p);
        }
        if (params.options.exportTranscripts.srt) {
          const p = `${basePath}.srt`;
          await fs.promises.writeFile(p, generateRetimedSrt(retimed), 'utf8');
          transcriptPaths.push(p);
        }
        if (params.options.exportTranscripts.vtt) {
          const p = `${basePath}.vtt`;
          await fs.promises.writeFile(p, generateRetimedVtt(retimed), 'utf8');
          transcriptPaths.push(p);
        }
        if (params.options.exportTranscripts.json) {
          const p = `${basePath}.json`;
          await fs.promises.writeFile(
            p,
            generateRetimedJson(params.transcript, retimed, params.keptIntervals, crossfadeSec),
            'utf8'
          );
          transcriptPaths.push(p);
        }
      }

      return {
        audioPath: params.options.outputPath,
        transcriptPaths,
        trimmedDuration,
      };
    }
  );

  ipcMain.handle('settings:get', () => getAppSettings());

  ipcMain.handle('settings:setApiKey', (_evt, apiKey: string) => {
    setStoredApiKey(apiKey);
    return getAppSettings();
  });

  ipcMain.handle(
    'settings:save',
    (_evt, patch: Parameters<typeof savePersistedSettings>[0]) => {
      savePersistedSettings(patch);
      return getAppSettings();
    }
  );

  ipcMain.handle('shell:showInFolder', async (_evt, filePath: string) => {
    shell.showItemInFolder(filePath);
  });
}
