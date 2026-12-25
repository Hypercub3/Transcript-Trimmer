import { contextBridge, ipcRenderer, webUtils } from 'electron';
import {
  AppSettings,
  ExportOptions,
  ExportProgress,
  ExportResult,
  MediaInfo,
  OpenRouterSttModel,
  PreviousSessionData,
  PreviousSessionSummary,
  ProjectFileData,
  StartupBehavior,
  TimeInterval,
  TranscribeOptions,
  TranscribeProgress,
  TranscriptData,
  VadAnalysisData,
  VadPreset,
  WaveformData,
} from '../shared/types';

export interface LoadMediaResult {
  media: MediaInfo;
  waveform: WaveformData;
  vad: VadAnalysisData;
}

export interface ElectronApi {
  getPathForFile: (file: File) => string;
  openMediaDialog: () => Promise<string | null>;
  loadMedia: (filePath: string) => Promise<LoadMediaResult>;
  prepareMediaOnly: (filePath: string) => Promise<MediaInfo>;
  listSttModels: () => Promise<{
    models: OpenRouterSttModel[];
    fromLiveCatalog: boolean;
    warning?: string;
  }>;
  transcribe: (params: {
    filePath: string;
    duration: number;
    vad: VadAnalysisData | null;
    options: TranscribeOptions;
  }) => Promise<TranscriptData>;
  saveProjectDialog: (defaultName: string) => Promise<string | null>;
  saveProject: (filePath: string, data: ProjectFileData) => Promise<void>;
  openProjectDialog: () => Promise<string | null>;
  loadProject: (filePath: string) => Promise<ProjectFileData>;
  getPreviousSessionSummary: () => Promise<PreviousSessionSummary | null>;
  loadPreviousSession: () => Promise<PreviousSessionData | null>;
  savePreviousSession: (data: PreviousSessionData) => Promise<PreviousSessionSummary>;
  savePreviousSessionSync: (data: PreviousSessionData) => boolean;
  clearPreviousSession: () => Promise<void>;
  chooseExportPath: (defaultName: string, format: string) => Promise<string | null>;
  runExport: (params: {
    inputPath: string;
    keptIntervals: TimeInterval[];
    options: ExportOptions;
    transcript: TranscriptData | null;
  }) => Promise<ExportResult>;
  getSettings: () => Promise<AppSettings>;
  setApiKey: (apiKey: string) => Promise<AppSettings>;
  saveSettings: (patch: {
    customPresets?: VadPreset[];
    defaultFillerWords?: string[];
    lastModel?: string;
    theme?: 'dark' | 'light';
    startupBehavior?: StartupBehavior;
  }) => Promise<AppSettings>;
  showInFolder: (filePath: string) => Promise<void>;
  onVadProgress: (cb: (payload: { percent: number; message: string }) => void) => () => void;
  onTranscribeProgress: (cb: (payload: TranscribeProgress) => void) => () => void;
  onExportProgress: (cb: (payload: ExportProgress) => void) => () => void;
  onMenuAction: (cb: (action: string) => void) => () => void;
  onStartupOpenFile: (cb: (filePath: string) => void) => () => void;
}

const api: ElectronApi = {
  getPathForFile: (file: File) => webUtils.getPathForFile(file),
  openMediaDialog: () => ipcRenderer.invoke('media:openDialog'),
  loadMedia: (filePath) => ipcRenderer.invoke('media:load', filePath),
  prepareMediaOnly: (filePath) => ipcRenderer.invoke('media:prepareOnly', filePath),
  listSttModels: () => ipcRenderer.invoke('openrouter:listModels'),
  transcribe: (params) => ipcRenderer.invoke('openrouter:transcribe', params),
  saveProjectDialog: (defaultName) => ipcRenderer.invoke('project:saveDialog', defaultName),
  saveProject: (filePath, data) => ipcRenderer.invoke('project:save', { filePath, data }),
  openProjectDialog: () => ipcRenderer.invoke('project:openDialog'),
  loadProject: (filePath) => ipcRenderer.invoke('project:load', filePath),
  getPreviousSessionSummary: () => ipcRenderer.invoke('session:getPreviousSummary'),
  loadPreviousSession: () => ipcRenderer.invoke('session:loadPrevious'),
  savePreviousSession: (data) => ipcRenderer.invoke('session:savePrevious', data),
  savePreviousSessionSync: (data) => ipcRenderer.sendSync('session:savePreviousSync', data),
  clearPreviousSession: () => ipcRenderer.invoke('session:clearPrevious'),
  chooseExportPath: (defaultName, format) =>
    ipcRenderer.invoke('export:choosePath', { defaultName, format }),
  runExport: (params) => ipcRenderer.invoke('export:run', params),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setApiKey: (apiKey) => ipcRenderer.invoke('settings:setApiKey', apiKey),
  saveSettings: (patch) => ipcRenderer.invoke('settings:save', patch),
  showInFolder: (filePath) => ipcRenderer.invoke('shell:showInFolder', filePath),
  onVadProgress: (cb) => {
    const handler = (_evt: Electron.IpcRendererEvent, payload: { percent: number; message: string }) =>
      cb(payload);
    ipcRenderer.on('vad:progress', handler);
    return () => ipcRenderer.removeListener('vad:progress', handler);
  },
  onTranscribeProgress: (cb) => {
    const handler = (_evt: Electron.IpcRendererEvent, payload: TranscribeProgress) => cb(payload);
    ipcRenderer.on('transcribe:progress', handler);
    return () => ipcRenderer.removeListener('transcribe:progress', handler);
  },
  onExportProgress: (cb) => {
    const handler = (_evt: Electron.IpcRendererEvent, payload: ExportProgress) => cb(payload);
    ipcRenderer.on('export:progress', handler);
    return () => ipcRenderer.removeListener('export:progress', handler);
  },
  onMenuAction: (cb) => {
    const handler = (_evt: Electron.IpcRendererEvent, action: string) => cb(action);
    ipcRenderer.on('menu:action', handler);
    return () => ipcRenderer.removeListener('menu:action', handler);
  },
  onStartupOpenFile: (cb) => {
    const handler = (_evt: Electron.IpcRendererEvent, filePath: string) => cb(filePath);
    ipcRenderer.on('startup:openFile', handler);
    return () => ipcRenderer.removeListener('startup:openFile', handler);
  },
};

contextBridge.exposeInMainWorld('electronApi', api);
