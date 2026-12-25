import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  AudioWaveform,
  Download,
  FolderOpen,
  History,
  Keyboard,
  Moon,
  RotateCcw,
  Save,
  Settings,
  Sun,
  Upload,
  X,
} from 'lucide-react';
import {
  AppSettings,
  DEFAULT_FILLER_WORDS,
  DEFAULT_VAD_CONFIG,
  ExportOptions,
  ExportProgress,
  ExportResult,
  ManualOverride,
  MediaInfo,
  OpenRouterSttModel,
  PreviousSessionData,
  PreviousSessionSummary,
  ProjectFileData,
  TimeInterval,
  TranscribeOptions,
  TranscribeProgress,
  TranscriptData,
  TranscriptViewMode,
  VadAnalysisData,
  VadConfig,
  VadPreset,
  WaveformData,
  WordToken,
} from '@shared/types';
import {
  PLAYBACK_RATES,
  computeSkipTargetTime,
  findNextKeptSegmentTime,
  findPreviousKeptSegmentTime,
} from '@shared/shortcuts';
import {
  computeEffectiveKeptIntervals,
  computeTrimmedDuration,
  findNextKeptTime,
  formatClockTime,
} from '@shared/timelineEngine';
import { WaveformCanvas, WaveformCanvasHandle } from './components/WaveformCanvas';
import { VadControlsPanel } from './components/VadControlsPanel';
import { TranscriptWorkspace, TranscriptWorkspaceHandle } from './components/TranscriptWorkspace';
import { ExportModal } from './components/ExportModal';
import { SettingsModal } from './components/SettingsModal';
import { ShortcutsModal } from './components/ShortcutsModal';

interface EditSnapshot {
  vadConfig: VadConfig;
  manualOverrides: ManualOverride[];
  wordEdits: Record<string, string>;
}

const MAX_UNDO = 60;

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function formatSavedTimestamp(iso: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  try {
    return date.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return date.toLocaleString();
  }
}

export default function App() {
  const [settings, setSettings] = useState<AppSettings>({
    hasApiKey: false,
    apiKeySource: 'none',
    ffmpegPath: null,
    ffprobePath: null,
    customPresets: [],
    defaultFillerWords: [...DEFAULT_FILLER_WORDS],
    lastModel: 'openai/whisper-large-v3-turbo',
    theme: 'dark',
    startupBehavior: 'restore-prompt',
  });

  // Startup previous-session prompt state
  const [previousSession, setPreviousSession] = useState<PreviousSessionSummary | null>(null);
  const [dismissedRestore, setDismissedRestore] = useState(false);

  // Loaded media & cached analyses
  const [media, setMedia] = useState<MediaInfo | null>(null);
  const [waveform, setWaveform] = useState<WaveformData | null>(null);
  const [vad, setVad] = useState<VadAnalysisData | null>(null);
  const [transcript, setTranscript] = useState<TranscriptData | null>(null);
  const [projectPath, setProjectPath] = useState<string | null>(null);

  // Editable timeline state (covered by Undo/Redo)
  const [vadConfig, setVadConfig] = useState<VadConfig>({ ...DEFAULT_VAD_CONFIG });
  const [manualOverrides, setManualOverrides] = useState<ManualOverride[]>([]);
  const [wordEdits, setWordEdits] = useState<Record<string, string>>({});
  const [undoStack, setUndoStack] = useState<EditSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<EditSnapshot[]>([]);

  // Transcript UI & OpenRouter state
  const [viewMode, setViewMode] = useState<TranscriptViewMode>('inline');
  const [selectedWordIds, setSelectedWordIds] = useState<Set<string>>(new Set());
  const [fillerWords, setFillerWords] = useState<string[]>([...DEFAULT_FILLER_WORDS]);
  const [models, setModels] = useState<OpenRouterSttModel[]>([]);
  const [modelsLoading, setModelsLoading] = useState(false);
  const [modelsWarning, setModelsWarning] = useState<string | null>(null);
  const [transcribeOptions, setTranscribeOptions] = useState<TranscribeOptions>({
    model: 'openai/whisper-large-v3-turbo',
    language: 'auto',
    diarize: false,
  });

  // Playback state
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [previewEdited, setPreviewEdited] = useState(true);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);

  // Waveform & transcript view toggles (shared with keyboard shortcuts)
  const [showVadCurve, setShowVadCurve] = useState(true);
  const [rangeSelection, setRangeSelection] = useState<TimeInterval | null>(null);
  const [showFillerDrawer, setShowFillerDrawer] = useState(false);
  const [showDeletedWords, setShowDeletedWords] = useState(false);

  // Progress / modals / UX state
  const [loadingMedia, setLoadingMedia] = useState<{ percent: number; message: string } | null>(null);
  const [transcribing, setTranscribing] = useState(false);
  const [transcribeProgress, setTranscribeProgress] = useState<TranscribeProgress | null>(null);
  const [showExportModal, setShowExportModal] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState<ExportProgress | null>(null);
  const [exportResult, setExportResult] = useState<ExportResult | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showShortcutsModal, setShowShortcutsModal] = useState(false);
  const [shortcutsQuery, setShortcutsQuery] = useState('');
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [toast, setToast] = useState<{ message: string; isError?: boolean } | null>(null);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const waveformRef = useRef<WaveformCanvasHandle | null>(null);
  const transcriptRef = useRef<TranscriptWorkspaceHandle | null>(null);
  const vadCommitTimerRef = useRef<number | null>(null);
  const pendingVadStartRef = useRef<VadConfig | null>(null);
  const latestSessionDataRef = useRef<PreviousSessionData | null>(null);
  const sessionDirtyVersionRef = useRef(0);
  const sessionSavedVersionRef = useRef(0);
  const skipNextAutosaveRef = useRef(false);

  const showToast = useCallback((message: string, isError = false) => {
    setToast({ message, isError });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(t);
  }, [toast]);

  // Apply theme to root document
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', settings.theme);
  }, [settings.theme]);

  // Apply inline typo edits onto transcript words cleanly
  const effectiveTranscript: TranscriptData | null = useMemo(() => {
    if (!transcript) return null;
    if (Object.keys(wordEdits).length === 0) return transcript;
    return {
      ...transcript,
      words: transcript.words.map((w) =>
        wordEdits[w.id] !== undefined ? { ...w, editedText: wordEdits[w.id] } : w
      ),
    };
  }, [transcript, wordEdits]);

  const duration = media?.duration ?? 0;

  // Live unified timeline computation (<2ms on slider change)
  const keptIntervals = useMemo(
    () =>
      computeEffectiveKeptIntervals(
        duration,
        vad,
        vadConfig,
        manualOverrides,
        effectiveTranscript?.words ?? []
      ),
    [duration, vad, vadConfig, manualOverrides, effectiveTranscript]
  );

  const trimmedDuration = useMemo(
    () => computeTrimmedDuration(keptIntervals, vadConfig.crossfadeMs / 1000),
    [keptIntervals, vadConfig.crossfadeMs]
  );

  // Refs for 60fps RAF playback loop
  const keptRef = useRef(keptIntervals);
  keptRef.current = keptIntervals;
  const previewEditedRef = useRef(previewEdited);
  previewEditedRef.current = previewEdited;

  // Initial settings & OpenRouter STT models load
  const refreshModels = useCallback(async () => {
    setModelsLoading(true);
    try {
      const res = await window.electronApi.listSttModels();
      setModels(res.models);
      setModelsWarning(res.warning ?? null);
      setTranscribeOptions((prev) => {
        if (res.models.some((m) => m.id === prev.model)) return prev;
        return { ...prev, model: res.models[0]?.id || prev.model };
      });
    } finally {
      setModelsLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([
      window.electronApi.getSettings(),
      window.electronApi.getPreviousSessionSummary().catch(() => null),
    ]).then(([s, summary]) => {
      if (!active) return;
      setSettings(s);
      setFillerWords(s.defaultFillerWords);
      setTranscribeOptions((prev) => ({ ...prev, model: s.lastModel || prev.model }));
      setPreviousSession(summary);
    });
    refreshModels();
    return () => {
      active = false;
    };
  }, [refreshModels]);

  // Subscribe to IPC progress streams
  useEffect(() => {
    const offVad = window.electronApi.onVadProgress((p) => setLoadingMedia(p));
    const offTrans = window.electronApi.onTranscribeProgress((p) => setTranscribeProgress(p));
    const offExp = window.electronApi.onExportProgress((p) => setExportProgress(p));
    return () => {
      offVad();
      offTrans();
      offExp();
    };
  }, []);

  // Push snapshot to Undo stack
  const pushUndoSnapshot = useCallback(
    (overrideStartVad?: VadConfig) => {
      const snap: EditSnapshot = {
        vadConfig: overrideStartVad ? { ...overrideStartVad } : { ...vadConfig },
        manualOverrides: [...manualOverrides],
        wordEdits: { ...wordEdits },
      };
      setUndoStack((prev) => [...prev.slice(-(MAX_UNDO - 1)), snap]);
      setRedoStack([]);
    },
    [vadConfig, manualOverrides, wordEdits]
  );

  const handleUndo = useCallback(() => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setRedoStack((r) => [
        ...r,
        { vadConfig: { ...vadConfig }, manualOverrides: [...manualOverrides], wordEdits: { ...wordEdits } },
      ]);
      setVadConfig(last.vadConfig);
      setManualOverrides(last.manualOverrides);
      setWordEdits(last.wordEdits);
      return prev.slice(0, -1);
    });
  }, [vadConfig, manualOverrides, wordEdits]);

  const handleRedo = useCallback(() => {
    setRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const next = prev[prev.length - 1];
      setUndoStack((u) => [
        ...u,
        { vadConfig: { ...vadConfig }, manualOverrides: [...manualOverrides], wordEdits: { ...wordEdits } },
      ]);
      setVadConfig(next.vadConfig);
      setManualOverrides(next.manualOverrides);
      setWordEdits(next.wordEdits);
      return prev.slice(0, -1);
    });
  }, [vadConfig, manualOverrides, wordEdits]);

  // Debounced undo grouping when dragging VAD sliders continuously
  const handleVadConfigChange = useCallback(
    (next: VadConfig) => {
      if (!pendingVadStartRef.current) {
        pendingVadStartRef.current = { ...vadConfig };
      }
      setVadConfig(next);
      if (vadCommitTimerRef.current) {
        window.clearTimeout(vadCommitTimerRef.current);
      }
      vadCommitTimerRef.current = window.setTimeout(() => {
        if (pendingVadStartRef.current) {
          pushUndoSnapshot(pendingVadStartRef.current);
          pendingVadStartRef.current = null;
        }
      }, 400);
    },
    [vadConfig, pushUndoSnapshot]
  );

  // Media loading
  const loadMediaFile = useCallback(
    async (filePath: string) => {
      setLoadingMedia({ percent: 2, message: 'Opening media file...' });
      setIsPlaying(false);
      if (audioRef.current) audioRef.current.pause();

      try {
        const res = await window.electronApi.loadMedia(filePath);
        setMedia(res.media);
        setWaveform(res.waveform);
        setVad(res.vad);
        setTranscript(null);
        setManualOverrides([]);
        setWordEdits({});
        setUndoStack([]);
        setRedoStack([]);
        setSelectedWordIds(new Set());
        setRangeSelection(null);
        setProjectPath(null);
        setCurrentTime(0);
        showToast(`Loaded "${res.media.fileName}" — Silero VAD ready.`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : String(err), true);
      } finally {
        setLoadingMedia(null);
      }
    },
    [showToast]
  );

  const applyLoadedProject = useCallback(
    async (proj: ProjectFileData, loadedProjectPath: string | null) => {
      const mediaInfo = await window.electronApi.prepareMediaOnly(proj.sourceFilePath);
      setMedia(mediaInfo);
      setVadConfig(proj.vadConfig);
      setManualOverrides(proj.manualOverrides || []);
      setVad(proj.vadAnalysis);
      setWaveform(proj.waveform);
      setTranscript(proj.transcript);
      const loadedEdits: Record<string, string> = {};
      for (const w of proj.transcript?.words ?? []) {
        if (w.editedText) loadedEdits[w.id] = w.editedText;
      }
      setWordEdits(loadedEdits);
      setFillerWords(proj.fillerWords?.length ? proj.fillerWords : settings.defaultFillerWords);
      if (proj.transcribeOptions) setTranscribeOptions(proj.transcribeOptions);
      setUndoStack([]);
      setRedoStack([]);
      setSelectedWordIds(new Set());
      setRangeSelection(null);
      setProjectPath(loadedProjectPath);
      setCurrentTime(0);
    },
    [settings.defaultFillerWords]
  );

  const openProjectFromPath = useCallback(
    async (filePath: string) => {
      setLoadingMedia({ percent: 15, message: 'Loading .ttrim project...' });
      setIsPlaying(false);
      if (audioRef.current) audioRef.current.pause();

      try {
        const proj = await window.electronApi.loadProject(filePath);
        await applyLoadedProject(proj, filePath);
        showToast(`Opened project "${filePath.split(/[\\/]/).pop()}".`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : String(err), true);
      } finally {
        setLoadingMedia(null);
      }
    },
    [applyLoadedProject, showToast]
  );

  const handleRestorePreviousSession = useCallback(async () => {
    setLoadingMedia({ percent: 15, message: 'Restoring previous project...' });
    setIsPlaying(false);
    if (audioRef.current) audioRef.current.pause();

    try {
      const session = await window.electronApi.loadPreviousSession();
      if (!session) {
        setPreviousSession(null);
        showToast('No previous project available to restore.', true);
        return;
      }
      skipNextAutosaveRef.current = true;
      await applyLoadedProject(session.project, session.projectPath);
      showToast(`Restored previous project "${session.project.sourceFileName}".`);
    } catch (err) {
      skipNextAutosaveRef.current = false;
      showToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setLoadingMedia(null);
    }
  }, [applyLoadedProject, showToast]);

  const handleForgetPreviousSession = useCallback(async () => {
    await window.electronApi.clearPreviousSession();
    setPreviousSession(null);
    setDismissedRestore(true);
  }, []);

  // Automatically persist the active working session so it can be restored on next launch
  useEffect(() => {
    if (!media) {
      latestSessionDataRef.current = null;
      return;
    }

    const sessionData: PreviousSessionData = {
      version: 1,
      projectPath,
      project: {
        version: 1,
        savedAt: new Date().toISOString(),
        sourceFilePath: media.filePath,
        sourceFileName: media.fileName,
        vadConfig,
        manualOverrides,
        vadAnalysis: vad,
        waveform,
        transcript: effectiveTranscript,
        fillerWords,
        transcribeOptions,
      },
    };

    latestSessionDataRef.current = sessionData;

    if (skipNextAutosaveRef.current) {
      skipNextAutosaveRef.current = false;
      return;
    }

    sessionDirtyVersionRef.current += 1;
    const targetVersion = sessionDirtyVersionRef.current;

    const timer = window.setTimeout(() => {
      window.electronApi
        .savePreviousSession(sessionData)
        .then((summary) => {
          sessionSavedVersionRef.current = Math.max(
            sessionSavedVersionRef.current,
            targetVersion
          );
          setPreviousSession(summary);
        })
        .catch(() => {
          // Ignore transient autosave errors
        });
    }, 1200);

    return () => window.clearTimeout(timer);
  }, [
    media,
    projectPath,
    vadConfig,
    manualOverrides,
    vad,
    waveform,
    effectiveTranscript,
    fillerWords,
    transcribeOptions,
  ]);

  // Flush any pending unsaved session state right before the window closes
  useEffect(() => {
    const handleBeforeUnload = () => {
      if (
        latestSessionDataRef.current &&
        sessionDirtyVersionRef.current > sessionSavedVersionRef.current
      ) {
        window.electronApi.savePreviousSessionSync(latestSessionDataRef.current);
        sessionSavedVersionRef.current = sessionDirtyVersionRef.current;
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, []);

  const handleOpenMediaDialog = useCallback(async () => {
    const filePath = await window.electronApi.openMediaDialog();
    if (filePath) await loadMediaFile(filePath);
  }, [loadMediaFile]);

  const handleOpenProjectDialog = useCallback(async () => {
    const filePath = await window.electronApi.openProjectDialog();
    if (filePath) await openProjectFromPath(filePath);
  }, [openProjectFromPath]);

  const handleSaveProject = useCallback(async () => {
    if (!media) return;
    let targetPath = projectPath;
    if (!targetPath) {
      const baseName = media.fileName.replace(/\.[^.]+$/, '');
      targetPath = await window.electronApi.saveProjectDialog(baseName);
      if (!targetPath) return;
    }

    const data: ProjectFileData = {
      version: 1,
      savedAt: new Date().toISOString(),
      sourceFilePath: media.filePath,
      sourceFileName: media.fileName,
      vadConfig,
      manualOverrides,
      vadAnalysis: vad,
      waveform,
      transcript: effectiveTranscript,
      fillerWords,
      transcribeOptions,
    };

    try {
      await window.electronApi.saveProject(targetPath, data);
      setProjectPath(targetPath);
      showToast(`Saved project to ${targetPath.split(/[\\/]/).pop()}.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), true);
    }
  }, [
    media,
    projectPath,
    vadConfig,
    manualOverrides,
    vad,
    waveform,
    effectiveTranscript,
    fillerWords,
    transcribeOptions,
    showToast,
  ]);

  // Transcription via OpenRouter
  const handleStartTranscribe = useCallback(async () => {
    if (!media) return;
    setTranscribing(true);
    setTranscribeProgress({
      stage: 'chunking',
      chunkIndex: 1,
      totalChunks: 1,
      percent: 2,
      message: 'Starting OpenRouter transcription...',
    });

    try {
      const result = await window.electronApi.transcribe({
        filePath: media.filePath,
        duration: media.duration,
        vad,
        options: transcribeOptions,
      });
      setTranscript(result);
      setWordEdits({});
      showToast(`Transcribed ${result.words.length} words with ${result.model}.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setTranscribing(false);
      setTranscribeProgress(null);
    }
  }, [media, vad, transcribeOptions, showToast]);

  // Manual timeline overrides
  const appendOverrides = useCallback(
    (newOverrides: ManualOverride[]) => {
      if (newOverrides.length === 0) return;
      pushUndoSnapshot();
      setManualOverrides((prev) => [...prev, ...newOverrides]);
    },
    [pushUndoSnapshot]
  );

  const handleCutWords = useCallback(
    (targetWords: WordToken[], reason: 'word' | 'search' | 'filler' = 'word') => {
      if (targetWords.length === 0) return;
      const sorted = [...targetWords].sort((a, b) => a.start - b.start);

      // Group contiguous words (gap < 0.35s) into single clean cut intervals so pauses between cut words also go cleanly
      const groups: ManualOverride[] = [];
      let curStart = sorted[0].start;
      let curEnd = sorted[0].end;

      for (let i = 1; i < sorted.length; i++) {
        if (sorted[i].start - curEnd <= 0.35 && reason === 'word') {
          curEnd = Math.max(curEnd, sorted[i].end);
        } else {
          groups.push({
            id: makeId('cut'),
            start: Math.max(0, curStart - 0.015),
            end: Math.min(duration, curEnd + 0.015),
            action: 'cut',
            reason,
          });
          curStart = sorted[i].start;
          curEnd = sorted[i].end;
        }
      }
      groups.push({
        id: makeId('cut'),
        start: Math.max(0, curStart - 0.015),
        end: Math.min(duration, curEnd + 0.015),
        action: 'cut',
        reason,
      });

      appendOverrides(groups);
    },
    [appendOverrides, duration]
  );

  const handleKeepWords = useCallback(
    (targetWords: WordToken[]) => {
      if (targetWords.length === 0) return;
      const sorted = [...targetWords].sort((a, b) => a.start - b.start);
      const start = Math.max(0, sorted[0].start - 0.02);
      const end = Math.min(duration, sorted[sorted.length - 1].end + 0.02);
      appendOverrides([
        {
          id: makeId('keep'),
          start,
          end,
          action: 'keep',
          reason: 'word',
        },
      ]);
    },
    [appendOverrides, duration]
  );

  const handleToggleGap = useCallback(
    (start: number, end: number, currentlyCut: boolean) => {
      appendOverrides([
        {
          id: makeId('gap'),
          start,
          end,
          action: currentlyCut ? 'keep' : 'cut',
          reason: 'gap',
        },
      ]);
    },
    [appendOverrides]
  );

  const handleEdgeAdjust = useCallback(
    (oldTime: number, newTime: number, side: 'start' | 'end') => {
      const start = Math.min(oldTime, newTime);
      const end = Math.max(oldTime, newTime);
      if (end - start < 0.005) return;

      // Expanding segment -> keep; shrinking segment -> cut
      const isExpand =
        (side === 'start' && newTime < oldTime) || (side === 'end' && newTime > oldTime);

      appendOverrides([
        {
          id: makeId('edge'),
          start,
          end,
          action: isExpand ? 'keep' : 'cut',
          reason: 'waveform',
        },
      ]);
    },
    [appendOverrides]
  );

  const handleApplyRangeOverride = useCallback(
    (start: number, end: number, action: 'cut' | 'keep') => {
      if (end - start < 0.01) return;
      appendOverrides([
        {
          id: makeId('range'),
          start,
          end,
          action,
          reason: 'waveform',
        },
      ]);
    },
    [appendOverrides]
  );

  const handleEditWordText = useCallback(
    (wordId: string, newText: string) => {
      pushUndoSnapshot();
      setWordEdits((prev) => ({ ...prev, [wordId]: newText }));
    },
    [pushUndoSnapshot]
  );

  const handleClearOverrides = useCallback(() => {
    pushUndoSnapshot();
    setManualOverrides([]);
  }, [pushUndoSnapshot]);

  // Audio playback controls + 60fps skip-cuts engine
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.playbackRate = playbackRate;
    audio.volume = volume;
    audio.muted = isMuted;
  }, [playbackRate, volume, isMuted, media]);

  useEffect(() => {
    let rafId = 0;

    const tick = () => {
      const audio = audioRef.current;
      if (audio && !audio.paused) {
        let t = audio.currentTime;
        if (previewEditedRef.current) {
          const nextKept = findNextKeptTime(t, keptRef.current);
          if (nextKept === null) {
            audio.pause();
            setIsPlaying(false);
            return;
          }
          if (nextKept > t + 0.025) {
            audio.currentTime = nextKept;
            t = nextKept;
          }
        }
        setCurrentTime(t);
        rafId = requestAnimationFrame(tick);
      }
    };

    if (isPlaying) {
      rafId = requestAnimationFrame(tick);
    }
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying]);

  const handleTogglePlay = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !media) return;

    if (audio.paused) {
      if (previewEdited) {
        const nextKept = findNextKeptTime(audio.currentTime, keptIntervals);
        if (nextKept === null) {
          const firstKept = keptIntervals[0]?.start ?? 0;
          audio.currentTime = firstKept;
          setCurrentTime(firstKept);
        } else if (nextKept > audio.currentTime + 0.02) {
          audio.currentTime = nextKept;
          setCurrentTime(nextKept);
        }
      }
      audio.play().catch((err) => showToast(`Playback failed: ${err.message}`, true));
      setIsPlaying(true);
    } else {
      audio.pause();
      setIsPlaying(false);
    }
  }, [media, previewEdited, keptIntervals, showToast]);

  const handleSeek = useCallback((timeSec: number) => {
    const audio = audioRef.current;
    const clamped = Math.max(0, Math.min(duration, timeSec));
    if (audio) {
      audio.currentTime = clamped;
    }
    setCurrentTime(clamped);
  }, [duration]);

  const handleSkip = useCallback(
    (deltaSec: number) => {
      const baseTime = audioRef.current ? audioRef.current.currentTime : currentTime;
      const target = computeSkipTargetTime(
        baseTime,
        deltaSec,
        duration,
        keptIntervals,
        previewEdited,
        isPlaying
      );
      handleSeek(target);
    },
    [currentTime, duration, keptIntervals, previewEdited, isPlaying, handleSeek]
  );

  const handleVolumeChange = useCallback((vol: number) => {
    const clamped = Math.max(0, Math.min(1, Math.round(vol * 100) / 100));
    setVolume(clamped);
    if (clamped > 0) setIsMuted(false);
  }, []);

  const handleStepPlaybackRate = useCallback((direction: -1 | 1) => {
    setPlaybackRate((prev) => {
      let idx = PLAYBACK_RATES.findIndex((r) => r >= prev - 0.001);
      if (idx === -1) idx = PLAYBACK_RATES.length - 1;
      const nextIdx = Math.max(0, Math.min(PLAYBACK_RATES.length - 1, idx + direction));
      return PLAYBACK_RATES[nextIdx];
    });
  }, []);

  // Preset save/delete
  const handleSavePreset = useCallback(
    async (name: string, config: VadConfig) => {
      const nextPreset: VadPreset = { id: makeId('preset'), name, config: { ...config } };
      const nextCustom = [...settings.customPresets, nextPreset];
      const updated = await window.electronApi.saveSettings({ customPresets: nextCustom });
      setSettings(updated);
      showToast(`Saved preset "${name}".`);
    },
    [settings.customPresets, showToast]
  );

  const handleDeletePreset = useCallback(
    async (id: string) => {
      const nextCustom = settings.customPresets.filter((p) => p.id !== id);
      const updated = await window.electronApi.saveSettings({ customPresets: nextCustom });
      setSettings(updated);
      showToast('Deleted custom preset.');
    },
    [settings.customPresets, showToast]
  );

  // Export handler
  const handleStartExport = useCallback(
    async (opts: Omit<ExportOptions, 'outputPath'>) => {
      if (!media) return;
      const baseName = `${media.fileName.replace(/\.[^.]+$/, '')}_trimmed`;
      const outPath = await window.electronApi.chooseExportPath(baseName, opts.format);
      if (!outPath) return;

      setExporting(true);
      setExportError(null);
      setExportResult(null);
      setExportProgress({ percent: 1, message: 'Starting FFmpeg export...' });

      try {
        const res = await window.electronApi.runExport({
          inputPath: media.filePath,
          keptIntervals,
          options: { ...opts, outputPath: outPath },
          transcript: effectiveTranscript,
        });
        setExportResult(res);
      } catch (err) {
        setExportError(err instanceof Error ? err.message : String(err));
      } finally {
        setExporting(false);
      }
    },
    [media, keptIntervals, effectiveTranscript]
  );

  // Open file dragged onto Transcript Trimmer.exe at startup
  useEffect(() => {
    return window.electronApi.onStartupOpenFile((filePath) => {
      if (filePath.toLowerCase().endsWith('.ttrim')) {
        openProjectFromPath(filePath);
      } else {
        loadMediaFile(filePath);
      }
    });
  }, [openProjectFromPath, loadMediaFile]);

  // Native Windows menu actions
  useEffect(() => {
    return window.electronApi.onMenuAction((action) => {
      switch (action) {
        case 'open-media':
          handleOpenMediaDialog();
          break;
        case 'open-project':
          handleOpenProjectDialog();
          break;
        case 'restore-previous':
          handleRestorePreviousSession();
          break;
        case 'save-project':
          handleSaveProject();
          break;
        case 'export':
          if (media) {
            setExportResult(null);
            setExportError(null);
            setShowExportModal(true);
          }
          break;
        case 'settings':
          setShowSettingsModal(true);
          break;
        case 'undo':
          handleUndo();
          break;
        case 'redo':
          handleRedo();
          break;
        case 'find':
          searchInputRef.current?.focus();
          break;
        case 'transcribe':
          if (media && !transcribing) {
            if (!settings.hasApiKey) {
              setShowSettingsModal(true);
            } else {
              handleStartTranscribe();
            }
          }
          break;
        case 'view-inline':
          setViewMode('inline');
          break;
        case 'view-clean':
          setViewMode('clean');
          break;
        case 'view-diff':
          setViewMode('diff');
          break;
        case 'toggle-theme': {
          const nextTheme = settings.theme === 'dark' ? 'light' : 'dark';
          window.electronApi.saveSettings({ theme: nextTheme }).then(setSettings);
          break;
        }
        case 'shortcuts':
          setShowShortcutsModal((v) => !v);
          break;
      }
    });
  }, [
    media,
    transcribing,
    settings.hasApiKey,
    settings.theme,
    handleOpenMediaDialog,
    handleOpenProjectDialog,
    handleRestorePreviousSession,
    handleSaveProject,
    handleStartTranscribe,
    handleUndo,
    handleRedo,
  ]);

  // Global keyboard shortcuts
  useEffect(() => {
    const isTextEntryElement = (el: HTMLElement | null): boolean => {
      if (!el) return false;
      if (el.isContentEditable) return true;
      if (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
      if (el.tagName === 'INPUT') {
        const inputType = ((el as HTMLInputElement).type || 'text').toLowerCase();
        return (
          inputType !== 'checkbox' &&
          inputType !== 'radio' &&
          inputType !== 'button' &&
          inputType !== 'submit' &&
          inputType !== 'range'
        );
      }
      return false;
    };

    const isRangeInput = (el: HTMLElement | null): boolean =>
      Boolean(el && el.tagName === 'INPUT' && (el as HTMLInputElement).type.toLowerCase() === 'range');

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const hasCtrlOrMeta = e.ctrlKey || e.metaKey;

      // 1. Escape closes modals, blurs search, clears selections, or closes filler drawer
      if (e.key === 'Escape') {
        if (showShortcutsModal) {
          e.preventDefault();
          setShowShortcutsModal(false);
          return;
        }
        if (showSettingsModal) {
          e.preventDefault();
          setShowSettingsModal(false);
          return;
        }
        if (showExportModal) {
          if (!exporting) {
            e.preventDefault();
            setShowExportModal(false);
          }
          return;
        }
        if (target && target === searchInputRef.current) {
          e.preventDefault();
          searchInputRef.current.blur();
          return;
        }
        if (selectedWordIds.size > 0 || rangeSelection) {
          e.preventDefault();
          setSelectedWordIds(new Set());
          setRangeSelection(null);
          return;
        }
        if (showFillerDrawer) {
          e.preventDefault();
          setShowFillerDrawer(false);
          return;
        }
        return;
      }

      // Suppress background shortcuts while any modal is open
      if (showShortcutsModal || showSettingsModal || showExportModal) {
        return;
      }

      const inTextEntry = isTextEntryElement(target);

      // 2. Alternative Redo (Ctrl+Shift+Z)
      if (hasCtrlOrMeta && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'z' && !inTextEntry) {
        e.preventDefault();
        handleRedo();
        return;
      }

      if (inTextEntry) return;

      // Let focused range sliders keep their native arrow/Home/End nudging
      if (
        isRangeInput(target) &&
        (e.key === 'ArrowLeft' ||
          e.key === 'ArrowRight' ||
          e.key === 'ArrowUp' ||
          e.key === 'ArrowDown' ||
          e.key === 'Home' ||
          e.key === 'End')
      ) {
        return;
      }

      // 3. Open Keyboard Shortcuts reference (?) — works even before loading media
      if (!hasCtrlOrMeta && !e.altKey && e.key === '?') {
        e.preventDefault();
        setShowShortcutsModal(true);
        return;
      }

      if (!media || hasCtrlOrMeta) return;

      const keyLower = e.key.toLowerCase();

      // Navigation (Back & Forward)
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (e.shiftKey) handleSkip(-15);
        else if (e.altKey) handleSkip(-0.5);
        else handleSkip(-5);
        return;
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (e.shiftKey) handleSkip(15);
        else if (e.altKey) handleSkip(0.5);
        else handleSkip(5);
        return;
      }

      if (e.altKey) return;

      if (keyLower === 'j' && !e.shiftKey) {
        e.preventDefault();
        handleSkip(-5);
        return;
      }
      if (keyLower === 'k' && !e.shiftKey) {
        e.preventDefault();
        handleTogglePlay();
        return;
      }
      if (keyLower === 'l' && !e.shiftKey) {
        e.preventDefault();
        handleSkip(5);
        return;
      }
      if (e.key === '[') {
        e.preventDefault();
        const baseTime = audioRef.current ? audioRef.current.currentTime : currentTime;
        handleSeek(findPreviousKeptSegmentTime(baseTime, keptIntervals));
        return;
      }
      if (e.key === ']') {
        e.preventDefault();
        const baseTime = audioRef.current ? audioRef.current.currentTime : currentTime;
        handleSeek(findNextKeptSegmentTime(baseTime, keptIntervals, duration));
        return;
      }
      if (e.key === 'Home') {
        e.preventDefault();
        handleSeek(0);
        return;
      }
      if (e.key === 'End') {
        e.preventDefault();
        handleSeek(duration);
        return;
      }

      // Playback controls
      if (e.code === 'Space') {
        e.preventDefault();
        handleTogglePlay();
        return;
      }
      if (keyLower === 'p' && !e.shiftKey) {
        e.preventDefault();
        setPreviewEdited((v) => !v);
        return;
      }
      if (e.key === ',' || e.key === '<') {
        e.preventDefault();
        handleStepPlaybackRate(-1);
        return;
      }
      if (e.key === '.' || e.key === '>') {
        e.preventDefault();
        handleStepPlaybackRate(1);
        return;
      }
      if (keyLower === 'm' && !e.shiftKey) {
        e.preventDefault();
        setIsMuted((v) => !v);
        return;
      }
      if (e.key === 'ArrowUp' && !e.shiftKey) {
        e.preventDefault();
        handleVolumeChange((isMuted ? 0 : volume) + 0.1);
        return;
      }
      if (e.key === 'ArrowDown' && !e.shiftKey) {
        e.preventDefault();
        handleVolumeChange((isMuted ? 0 : volume) - 0.1);
        return;
      }

      // Transcript & Waveform Editing
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedWordIds.size > 0 && effectiveTranscript) {
          e.preventDefault();
          const wordsToCut = effectiveTranscript.words.filter((w) => selectedWordIds.has(w.id));
          handleCutWords(wordsToCut, 'word');
          setSelectedWordIds(new Set());
          return;
        }
        if (rangeSelection && rangeSelection.end - rangeSelection.start > 0.02) {
          e.preventDefault();
          handleApplyRangeOverride(rangeSelection.start, rangeSelection.end, 'cut');
          setRangeSelection(null);
          return;
        }
      }
      if (keyLower === 'r' && !e.shiftKey) {
        if (selectedWordIds.size > 0 && effectiveTranscript) {
          e.preventDefault();
          const wordsToKeep = effectiveTranscript.words.filter((w) => selectedWordIds.has(w.id));
          handleKeepWords(wordsToKeep);
          setSelectedWordIds(new Set());
          return;
        }
        if (rangeSelection && rangeSelection.end - rangeSelection.start > 0.02) {
          e.preventDefault();
          handleApplyRangeOverride(rangeSelection.start, rangeSelection.end, 'keep');
          setRangeSelection(null);
          return;
        }
      }
      if (e.key === 'F2' && !e.shiftKey) {
        if (transcriptRef.current?.editSelectedWord()) {
          e.preventDefault();
        }
        return;
      }
      if (keyLower === 'd' && !e.shiftKey) {
        e.preventDefault();
        setShowDeletedWords((v) => !v);
        return;
      }
      if (keyLower === 'f' && !e.shiftKey) {
        e.preventDefault();
        setShowFillerDrawer((v) => !v);
        return;
      }

      // Waveform & View
      if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        waveformRef.current?.zoomIn();
        return;
      }
      if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        waveformRef.current?.zoomOut();
        return;
      }
      if (e.key === '0' && !e.shiftKey) {
        e.preventDefault();
        waveformRef.current?.resetZoom();
        return;
      }
      if (keyLower === 'v' && !e.shiftKey) {
        e.preventDefault();
        setShowVadCurve((v) => !v);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    media,
    duration,
    currentTime,
    keptIntervals,
    volume,
    isMuted,
    selectedWordIds,
    rangeSelection,
    effectiveTranscript,
    showShortcutsModal,
    showSettingsModal,
    showExportModal,
    exporting,
    showFillerDrawer,
    handleTogglePlay,
    handleCutWords,
    handleKeepWords,
    handleApplyRangeOverride,
    handleSkip,
    handleSeek,
    handleVolumeChange,
    handleStepPlaybackRate,
    handleRedo,
  ]);

  // Window drag & drop (audio/video or .ttrim project)
  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingFile(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    const filePath = window.electronApi.getPathForFile(file);
    if (!filePath) return;

    if (filePath.toLowerCase().endsWith('.ttrim')) {
      await openProjectFromPath(filePath);
    } else {
      await loadMediaFile(filePath);
    }
  };

  const savedPercent =
    duration > 0 ? Math.max(0, Math.round(((duration - trimmedDuration) / duration) * 100)) : 0;

  return (
    <div
      className="app-shell"
      onDragOver={(e) => {
        e.preventDefault();
        if (!isDraggingFile) setIsDraggingFile(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node)) return;
        setIsDraggingFile(false);
      }}
      onDrop={handleDrop}
    >
      {/* Hidden native HTMLAudioElement powered by ttrim-media:// byte-range streaming */}
      <audio
        ref={audioRef}
        src={media?.playbackUrl}
        preload="auto"
        onEnded={() => setIsPlaying(false)}
        onPause={() => setIsPlaying(false)}
        onPlay={() => setIsPlaying(true)}
      />

      {/* Top Application Bar */}
      <header className="topbar">
        <div className="topbar-left">
          <div className="brand">
            <div className="brand-icon">
              <AudioWaveform size={15} />
            </div>
            Transcript Trimmer
          </div>

          <button className="btn" onClick={handleOpenMediaDialog} title="Open audio or video file (Ctrl+O)">
            <Upload size={13} />
            Open Media
          </button>

          <button className="btn" onClick={handleOpenProjectDialog} title="Open saved .ttrim project (Ctrl+Shift+O)">
            <FolderOpen size={13} />
            Open Project
          </button>

          {media && (
            <button className="btn" onClick={handleSaveProject} title="Save .ttrim project (Ctrl+S)">
              <Save size={13} />
              Save
            </button>
          )}
        </div>

        <div className="topbar-center">
          {media && (
            <>
              <div className="file-pill" title={media.filePath}>
                <span className="file-pill-name">{media.fileName}</span>
                <span className="badge">{media.codec.toUpperCase()}</span>
              </div>
              <div className="savings-pill">
                {formatClockTime(duration)} → {formatClockTime(trimmedDuration)} (-{savedPercent}%)
              </div>
            </>
          )}
        </div>

        <div className="topbar-right">
          {media && (
            <button
              className="btn btn-primary"
              onClick={() => {
                setExportResult(null);
                setExportError(null);
                setShowExportModal(true);
              }}
              title="Export trimmed audio & re-timed transcripts (Ctrl+E)"
            >
              <Download size={13} />
              Export
            </button>
          )}

          <button
            className="btn btn-icon"
            title="Keyboard Shortcuts (? or Ctrl+/)"
            onClick={() => setShowShortcutsModal(true)}
          >
            <Keyboard size={14} />
          </button>

          <button
            className="btn btn-icon"
            title="Toggle Light / Dark theme (Ctrl+Shift+L)"
            onClick={async () => {
              const nextTheme = settings.theme === 'dark' ? 'light' : 'dark';
              const updated = await window.electronApi.saveSettings({ theme: nextTheme });
              setSettings(updated);
            }}
          >
            {settings.theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
          </button>

          <button
            className="btn"
            onClick={() => setShowSettingsModal(true)}
            title="OpenRouter API Key & Settings (Ctrl+,)"
          >
            <Settings size={14} />
            Settings
            {!settings.hasApiKey && (
              <span
                style={{
                  width: 7,
                  height: 7,
                  borderRadius: 99,
                  background: 'var(--warn)',
                }}
              />
            )}
          </button>
        </div>
      </header>

      {/* Main Content */}
      {loadingMedia ? (
        <div className="empty-stage">
          <div style={{ width: 420, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ fontSize: 16, fontWeight: 600 }}>{loadingMedia.message}</div>
            <div className="progress-bar-track">
              <div className="progress-bar-fill" style={{ width: `${loadingMedia.percent}%` }} />
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              Running local FFmpeg decoding + Silero VAD v5 neural speech analysis ({loadingMedia.percent}%)
            </div>
          </div>
        </div>
      ) : !media ? (
        <div className="empty-stage">
          {settings.startupBehavior === 'restore-prompt' &&
            previousSession &&
            !dismissedRestore && (
              <div className="restore-card">
                <div className="restore-card-header">
                  <div className="restore-card-title">
                    <History size={16} style={{ color: 'var(--accent)' }} />
                    <span>Restore Previous Project</span>
                  </div>
                  <button
                    className="btn btn-ghost btn-icon btn-sm"
                    title="Start with a clean canvas"
                    onClick={() => setDismissedRestore(true)}
                  >
                    <X size={14} />
                  </button>
                </div>

                <div className="restore-card-details">
                  <div className="restore-card-file" title={previousSession.sourceFilePath}>
                    <span className="restore-card-filename">
                      {previousSession.sourceFileName}
                    </span>
                    {previousSession.projectPath && (
                      <span
                        className="badge badge-accent"
                        title={previousSession.projectPath}
                      >
                        {previousSession.projectPath.split(/[\\/]/).pop()}
                      </span>
                    )}
                  </div>

                  <div className="restore-card-meta">
                    {previousSession.savedAt && (
                      <span>Last active {formatSavedTimestamp(previousSession.savedAt)}</span>
                    )}
                    {previousSession.duration > 0 && (
                      <span>{formatClockTime(previousSession.duration)}</span>
                    )}
                    {previousSession.hasTranscript && (
                      <span>{previousSession.wordCount.toLocaleString()} words</span>
                    )}
                    {previousSession.manualOverrideCount > 0 && (
                      <span>
                        {previousSession.manualOverrideCount}{' '}
                        {previousSession.manualOverrideCount === 1 ? 'edit' : 'edits'}
                      </span>
                    )}
                  </div>

                  {!previousSession.sourceExists && (
                    <div className="restore-card-warning">
                      <AlertTriangle size={13} style={{ flexShrink: 0 }} />
                      <span title={previousSession.sourceFilePath}>
                        Source file not found at original location.
                      </span>
                    </div>
                  )}
                </div>

                <div className="restore-card-actions">
                  <button
                    className="btn btn-primary"
                    disabled={!previousSession.sourceExists}
                    onClick={handleRestorePreviousSession}
                  >
                    <RotateCcw size={13} />
                    Restore Previous Project
                  </button>
                  <button className="btn" onClick={() => setDismissedRestore(true)}>
                    Clean Canvas
                  </button>
                  {!previousSession.sourceExists && (
                    <button
                      className="btn btn-danger btn-sm"
                      onClick={handleForgetPreviousSession}
                    >
                      Dismiss &amp; Clear
                    </button>
                  )}
                </div>
              </div>
            )}

          <div className="drop-card" onClick={handleOpenMediaDialog}>
            <div
              className="brand-icon"
              style={{ width: 52, height: 52, borderRadius: 14 }}
            >
              <AudioWaveform size={28} />
            </div>
            <div style={{ fontSize: 19, fontWeight: 700 }}>
              Drop an audio or video file to start trimming
            </div>
            <div style={{ color: 'var(--text-secondary)', maxWidth: 420, lineHeight: 1.55 }}>
              Supports WAV, MP3, M4A, FLAC, OGG, AAC, WMA, MP4, MKV, MOV, WEBM — or drop a saved{' '}
              <code>.ttrim</code> project file.
            </div>
            <div style={{ display: 'flex', gap: 10, marginTop: 6 }}>
              <button
                className="btn btn-primary"
                onClick={(e) => {
                  e.stopPropagation();
                  handleOpenMediaDialog();
                }}
              >
                <Upload size={14} />
                Browse Media File
              </button>
              <button
                className="btn"
                onClick={(e) => {
                  e.stopPropagation();
                  handleOpenProjectDialog();
                }}
              >
                <FolderOpen size={14} />
                Open .ttrim Project
              </button>
            </div>
          </div>
        </div>
      ) : (
        <main className="workspace-body">
          <WaveformCanvas
            ref={waveformRef}
            waveform={waveform}
            vad={vad}
            vadConfig={vadConfig}
            keptIntervals={keptIntervals}
            duration={duration}
            currentTime={currentTime}
            isPlaying={isPlaying}
            previewEdited={previewEdited}
            playbackRate={playbackRate}
            volume={volume}
            isMuted={isMuted}
            showVadCurve={showVadCurve}
            rangeSelection={rangeSelection}
            onTogglePlay={handleTogglePlay}
            onSeek={handleSeek}
            onSkip={handleSkip}
            onTogglePreviewEdited={setPreviewEdited}
            onPlaybackRateChange={setPlaybackRate}
            onVolumeChange={handleVolumeChange}
            onToggleMute={() => setIsMuted((v) => !v)}
            onToggleVadCurve={() => setShowVadCurve((v) => !v)}
            onRangeSelectionChange={setRangeSelection}
            onEdgeAdjust={handleEdgeAdjust}
            onApplyRangeOverride={handleApplyRangeOverride}
          />

          <div className="editor-split">
            <VadControlsPanel
              config={vadConfig}
              customPresets={settings.customPresets}
              hasTranscript={Boolean(effectiveTranscript && effectiveTranscript.words.length > 0)}
              keptSegmentCount={keptIntervals.length}
              originalDuration={duration}
              trimmedDuration={trimmedDuration}
              manualOverrideCount={manualOverrides.length}
              onChange={handleVadConfigChange}
              onSavePreset={handleSavePreset}
              onDeletePreset={handleDeletePreset}
              onClearOverrides={handleClearOverrides}
            />

            <TranscriptWorkspace
              ref={transcriptRef}
              transcript={effectiveTranscript}
              keptIntervals={keptIntervals}
              duration={duration}
              currentTime={currentTime}
              isPlaying={isPlaying}
              viewMode={viewMode}
              models={models}
              modelsLoading={modelsLoading}
              modelsWarning={modelsWarning}
              hasApiKey={settings.hasApiKey}
              transcribeOptions={transcribeOptions}
              transcribing={transcribing}
              transcribeProgress={transcribeProgress}
              fillerWords={fillerWords}
              canUndo={undoStack.length > 0}
              canRedo={redoStack.length > 0}
              searchInputRef={searchInputRef}
              selectedWordIds={selectedWordIds}
              showFillerDrawer={showFillerDrawer}
              showDeletedWords={showDeletedWords}
              onSelectWords={setSelectedWordIds}
              onToggleFillerDrawer={() => setShowFillerDrawer((v) => !v)}
              onToggleShowDeletedWords={() => setShowDeletedWords((v) => !v)}
              onViewModeChange={setViewMode}
              onTranscribeOptionsChange={setTranscribeOptions}
              onRefreshModels={refreshModels}
              onStartTranscribe={handleStartTranscribe}
              onOpenSettings={() => setShowSettingsModal(true)}
              onSeek={handleSeek}
              onCutWords={handleCutWords}
              onKeepWords={handleKeepWords}
              onToggleGap={handleToggleGap}
              onEditWordText={handleEditWordText}
              onFillerWordsChange={setFillerWords}
              onUndo={handleUndo}
              onRedo={handleRedo}
            />
          </div>
        </main>
      )}

      {/* Drag & Drop Overlay */}
      {isDraggingFile && (
        <div className="drop-overlay">
          <div className="drop-overlay-box">
            Drop Audio, Video, or .ttrim Project to Open
          </div>
        </div>
      )}

      {/* Export Modal */}
      {showExportModal && media && (
        <ExportModal
          fileName={media.fileName}
          defaultCrossfadeMs={vadConfig.crossfadeMs}
          hasTranscript={Boolean(effectiveTranscript && effectiveTranscript.words.length > 0)}
          keptSegmentCount={keptIntervals.length}
          trimmedDuration={trimmedDuration}
          exporting={exporting}
          progress={exportProgress}
          result={exportResult}
          error={exportError}
          onClose={() => setShowExportModal(false)}
          onStartExport={handleStartExport}
          onShowInFolder={(p) => window.electronApi.showInFolder(p)}
        />
      )}

      {/* Settings Modal */}
      {showSettingsModal && (
        <SettingsModal
          settings={settings}
          onClose={() => setShowSettingsModal(false)}
          onSaveApiKey={async (key) => {
            const updated = await window.electronApi.setApiKey(key);
            setSettings(updated);
            refreshModels();
          }}
          onSaveSettings={async (patch) => {
            const updated = await window.electronApi.saveSettings(patch);
            setSettings(updated);
            if (patch.defaultFillerWords) setFillerWords(patch.defaultFillerWords);
            if (patch.startupBehavior === 'restore-prompt') {
              setDismissedRestore(false);
              window.electronApi
                .getPreviousSessionSummary()
                .then((summary) => setPreviousSession(summary))
                .catch(() => {});
            }
          }}
          onTestOpenRouter={async () => {
            const res = await window.electronApi.listSttModels();
            setModels(res.models);
            setModelsWarning(res.warning ?? null);
            return res.fromLiveCatalog
              ? { ok: true, message: `Connected! Loaded ${res.models.length} live OpenRouter STT models.` }
              : { ok: false, message: res.warning || 'Could not load live OpenRouter STT catalog.' };
          }}
        />
      )}

      {/* Keyboard Shortcuts Modal */}
      {showShortcutsModal && (
        <ShortcutsModal
          query={shortcutsQuery}
          onQueryChange={setShortcutsQuery}
          onClose={() => setShowShortcutsModal(false)}
        />
      )}

      {/* Status Toast */}
      {toast && (
        <div className={`toast ${toast.isError ? 'error' : ''}`}>
          <span>{toast.message}</span>
        </div>
      )}
    </div>
  );
}
