import React, { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Columns2,
  FileText,
  Highlighter,
  KeyRound,
  Mic,
  Redo2,
  RefreshCw,
  Scissors,
  Search,
  Sparkles,
  Strikethrough,
  Undo2,
  X,
} from 'lucide-react';
import {
  InlineTimelineItem,
  OpenRouterSttModel,
  TimeInterval,
  TranscribeOptions,
  TranscribeProgress,
  TranscriptData,
  TranscriptViewMode,
  WordToken,
} from '@shared/types';
import {
  buildInlineTimelineItems,
  getIntervalCutRatio,
  normalizeWordForMatch,
} from '@shared/timelineEngine';

export interface TranscriptWorkspaceHandle {
  editSelectedWord: () => boolean;
}

interface TranscriptWorkspaceProps {
  transcript: TranscriptData | null;
  keptIntervals: TimeInterval[];
  duration: number;
  currentTime: number;
  isPlaying: boolean;
  viewMode: TranscriptViewMode;
  models: OpenRouterSttModel[];
  modelsLoading: boolean;
  modelsWarning: string | null;
  hasApiKey: boolean;
  transcribeOptions: TranscribeOptions;
  transcribing: boolean;
  transcribeProgress: TranscribeProgress | null;
  fillerWords: string[];
  canUndo: boolean;
  canRedo: boolean;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  selectedWordIds: Set<string>;
  showFillerDrawer: boolean;
  showDeletedWords: boolean;
  onSelectWords: (ids: Set<string>) => void;
  onToggleFillerDrawer: () => void;
  onToggleShowDeletedWords: () => void;
  onViewModeChange: (mode: TranscriptViewMode) => void;
  onTranscribeOptionsChange: (opts: TranscribeOptions) => void;
  onRefreshModels: () => void;
  onStartTranscribe: () => void;
  onOpenSettings: () => void;
  onSeek: (timeSec: number) => void;
  onCutWords: (words: WordToken[], reason?: 'word' | 'search' | 'filler') => void;
  onKeepWords: (words: WordToken[]) => void;
  onToggleGap: (start: number, end: number, currentlyCut: boolean) => void;
  onEditWordText: (wordId: string, newText: string) => void;
  onFillerWordsChange: (list: string[]) => void;
  onUndo: () => void;
  onRedo: () => void;
}

const LANGUAGES = [
  { code: 'auto', label: 'Auto-detect' },
  { code: 'en', label: 'English (en)' },
  { code: 'es', label: 'Spanish (es)' },
  { code: 'fr', label: 'French (fr)' },
  { code: 'de', label: 'German (de)' },
  { code: 'pt', label: 'Portuguese (pt)' },
  { code: 'it', label: 'Italian (it)' },
  { code: 'nl', label: 'Dutch (nl)' },
  { code: 'ja', label: 'Japanese (ja)' },
  { code: 'ko', label: 'Korean (ko)' },
  { code: 'zh', label: 'Chinese (zh)' },
  { code: 'hi', label: 'Hindi (hi)' },
];

export const TranscriptWorkspace = forwardRef<TranscriptWorkspaceHandle, TranscriptWorkspaceProps>(({
  transcript,
  keptIntervals,
  duration,
  currentTime,
  isPlaying,
  viewMode,
  models,
  modelsLoading,
  modelsWarning,
  hasApiKey,
  transcribeOptions,
  transcribing,
  transcribeProgress,
  fillerWords,
  canUndo,
  canRedo,
  searchInputRef,
  selectedWordIds,
  showFillerDrawer,
  showDeletedWords,
  onSelectWords,
  onToggleFillerDrawer,
  onToggleShowDeletedWords,
  onViewModeChange,
  onTranscribeOptionsChange,
  onRefreshModels,
  onStartTranscribe,
  onOpenSettings,
  onSeek,
  onCutWords,
  onKeepWords,
  onToggleGap,
  onEditWordText,
  onFillerWordsChange,
  onUndo,
  onRedo,
}, ref) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [highlightFillers, setHighlightFillers] = useState(true);
  const [fillerInputText, setFillerInputText] = useState(fillerWords.join(', '));
  const [editingWordId, setEditingWordId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');

  const dragAnchorIdxRef = useRef<number | null>(null);
  const isDraggingWordsRef = useRef(false);
  const activeWordElRef = useRef<HTMLSpanElement | null>(null);
  const activeDiffTrimmedElRef = useRef<HTMLSpanElement | null>(null);
  const lastScrolledWordIdRef = useRef<string | null>(null);

  useEffect(() => {
    setFillerInputText(fillerWords.join(', '));
  }, [fillerWords]);

  useEffect(() => {
    const onUp = () => {
      isDraggingWordsRef.current = false;
    };
    window.addEventListener('mouseup', onUp);
    return () => window.removeEventListener('mouseup', onUp);
  }, []);

  const words = transcript?.words ?? [];

  useImperativeHandle(
    ref,
    () => ({
      editSelectedWord: () => {
        if (selectedWordIds.size === 0 || words.length === 0) return false;
        const target = words.find((w) => selectedWordIds.has(w.id));
        if (!target) return false;
        setEditingWordId(target.id);
        setEditingText(target.editedText ?? target.text);
        return true;
      },
    }),
    [selectedWordIds, words]
  );

  const wordIndexById = useMemo(() => {
    const map = new Map<string, number>();
    words.forEach((w, idx) => map.set(w.id, idx));
    return map;
  }, [words]);

  const inlineItems: InlineTimelineItem[] = useMemo(
    () => buildInlineTimelineItems(words, keptIntervals, duration),
    [words, keptIntervals, duration]
  );

  const wordCutMap = useMemo(() => {
    const map = new Map<string, boolean>();
    for (const w of words) {
      map.set(w.id, getIntervalCutRatio(w.start, w.end, keptIntervals) >= 0.5);
    }
    return map;
  }, [words, keptIntervals]);

  // Filler word matching
  const fillerSet = useMemo(
    () => new Set(fillerWords.map((f) => f.trim().toLowerCase()).filter(Boolean)),
    [fillerWords]
  );

  const fillerWordMatches = useMemo(
    () =>
      words.filter((w) => {
        const norm = normalizeWordForMatch(w.editedText ?? w.text);
        return fillerSet.has(norm);
      }),
    [words, fillerSet]
  );

  const fillerWordIdSet = useMemo(
    () => new Set(fillerWordMatches.map((w) => w.id)),
    [fillerWordMatches]
  );

  const survivingWords = useMemo(
    () => words.filter((w) => !wordCutMap.get(w.id)),
    [words, wordCutMap]
  );

  const activeFillerCount = useMemo(
    () => fillerWordMatches.filter((w) => !wordCutMap.get(w.id)).length,
    [fillerWordMatches, wordCutMap]
  );

  const hiddenInCleanCount = useMemo(
    () => words.filter((w) => wordCutMap.get(w.id) || fillerWordIdSet.has(w.id)).length,
    [words, wordCutMap, fillerWordIdSet]
  );

  const trimmedDisplayWords = useMemo(
    () =>
      showDeletedWords
        ? words
        : words.filter((w) => !wordCutMap.get(w.id) && !fillerWordIdSet.has(w.id)),
    [showDeletedWords, words, wordCutMap, fillerWordIdSet]
  );

  // Active word for karaoke follow-along
  const activeWordId = useMemo(() => {
    if (words.length === 0) return null;
    // Binary search for word containing currentTime
    let lo = 0;
    let hi = words.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const w = words[mid];
      if (currentTime < w.start - 0.02) {
        hi = mid - 1;
      } else if (currentTime > w.end + 0.04) {
        lo = mid + 1;
      } else {
        return w.id;
      }
    }
    return null;
  }, [words, currentTime]);

  // Always follow playback by auto-scrolling the active karaoke word into view
  useEffect(() => {
    if (!isPlaying || !activeWordId) return;
    if (lastScrolledWordIdRef.current === activeWordId) return;
    lastScrolledWordIdRef.current = activeWordId;
    activeWordElRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    activeDiffTrimmedElRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [activeWordId, isPlaying]);

  // Search matching (supports single words or multi-word phrases!)
  const searchMatchIds = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q || words.length === 0) return new Set<string>();
    const qTokens = q.split(/\s+/).filter(Boolean);
    const matches = new Set<string>();

    if (qTokens.length === 1) {
      for (const w of words) {
        const display = (w.editedText ?? w.text).toLowerCase();
        if (display.includes(qTokens[0])) {
          matches.add(w.id);
        }
      }
    } else {
      for (let i = 0; i <= words.length - qTokens.length; i++) {
        let allMatch = true;
        for (let k = 0; k < qTokens.length; k++) {
          const norm = normalizeWordForMatch(words[i + k].editedText ?? words[i + k].text);
          if (!norm.includes(qTokens[k])) {
            allMatch = false;
            break;
          }
        }
        if (allMatch) {
          for (let k = 0; k < qTokens.length; k++) {
            matches.add(words[i + k].id);
          }
        }
      }
    }
    return matches;
  }, [searchQuery, words]);

  const selectedWords = useMemo(
    () => words.filter((w) => selectedWordIds.has(w.id)),
    [words, selectedWordIds]
  );

  const selectRangeBetween = (idxA: number, idxB: number) => {
    const lo = Math.min(idxA, idxB);
    const hi = Math.max(idxA, idxB);
    const next = new Set<string>();
    for (let i = lo; i <= hi; i++) {
      if (words[i]) next.add(words[i].id);
    }
    onSelectWords(next);
  };

  const handleWordMouseDown = (e: React.MouseEvent, word: WordToken) => {
    if (editingWordId === word.id) return;
    if (e.detail >= 2) return; // let double-click trigger inline typo edit

    const idx = wordIndexById.get(word.id) ?? 0;
    if (e.shiftKey && dragAnchorIdxRef.current !== null) {
      selectRangeBetween(dragAnchorIdxRef.current, idx);
    } else {
      dragAnchorIdxRef.current = idx;
      isDraggingWordsRef.current = true;
      onSelectWords(new Set([word.id]));
      onSeek(word.start);
    }
  };

  const handleWordMouseEnter = (word: WordToken) => {
    if (!isDraggingWordsRef.current || dragAnchorIdxRef.current === null) return;
    const idx = wordIndexById.get(word.id);
    if (idx !== undefined) {
      selectRangeBetween(dragAnchorIdxRef.current, idx);
    }
  };

  const handleWordDoubleClick = (e: React.MouseEvent, word: WordToken) => {
    e.stopPropagation();
    setEditingWordId(word.id);
    setEditingText(word.editedText ?? word.text);
  };

  const commitWordEdit = () => {
    if (editingWordId && editingText.trim()) {
      onEditWordText(editingWordId, editingText.trim());
    }
    setEditingWordId(null);
  };

  const renderWordSpan = (
    word: WordToken,
    isCut: boolean,
    activeRef?: React.RefObject<HTMLSpanElement | null>
  ) => {
    const display = word.editedText ?? word.text;
    const isActive = activeWordId === word.id;
    const isSelected = selectedWordIds.has(word.id);
    const isFiller = highlightFillers && fillerSet.has(normalizeWordForMatch(display));
    const isSearch = searchMatchIds.has(word.id);

    if (editingWordId === word.id) {
      return (
        <input
          key={word.id}
          className="word-edit-input"
          style={{ width: `${Math.max(4, editingText.length + 2)}ch` }}
          value={editingText}
          onChange={(e) => setEditingText(e.target.value)}
          onBlur={commitWordEdit}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') commitWordEdit();
            if (e.key === 'Escape') setEditingWordId(null);
          }}
          autoFocus
        />
      );
    }

    const classes = [
      'word-token',
      isCut ? 'is-cut' : '',
      isActive ? 'is-active' : '',
      isSelected ? 'is-selected' : '',
      isFiller ? 'is-filler' : '',
      isSearch ? 'is-search-match' : '',
      word.editedText ? 'is-edited' : '',
    ]
      .filter(Boolean)
      .join(' ');

    return (
      <span
        key={word.id}
        ref={activeRef && isActive ? activeRef : undefined}
        className={classes}
        title={
          isCut
            ? `${word.start.toFixed(2)}s–${word.end.toFixed(2)}s (Cut — click Keep or Alt+Click to restore, double-click to edit typo)`
            : `${word.start.toFixed(2)}s–${word.end.toFixed(2)}s (Click to seek, drag/Shift-click to select, Del to cut, double-click to edit typo)`
        }
        onMouseDown={(e) => {
          if (e.altKey && isCut) {
            e.preventDefault();
            onKeepWords([word]);
            return;
          }
          handleWordMouseDown(e, word);
        }}
        onMouseEnter={() => handleWordMouseEnter(word)}
        onDoubleClick={(e) => handleWordDoubleClick(e, word)}
      >
        {display}
      </span>
    );
  };

  const renderInlineList = (activeRef?: React.RefObject<HTMLSpanElement | null>) => {
    let lastSpeaker: string | undefined;
    return inlineItems.map((item) => {
      if (item.type === 'gap') {
        return (
          <button
            key={item.id}
            className={`gap-chip ${item.isCut ? 'is-cut' : 'is-kept'}`}
            title={
              item.isCut
                ? `Trimmed pause (${item.duration.toFixed(2)}s) — click to restore`
                : `Kept pause (${item.duration.toFixed(2)}s) — click to trim`
            }
            onClick={(e) => {
              e.stopPropagation();
              onToggleGap(item.start, item.end, item.isCut);
            }}
          >
            {item.duration.toFixed(1)}s {item.isCut ? 'cut' : 'kept'}
          </button>
        );
      }

      const showSpeaker = item.word.speaker && item.word.speaker !== lastSpeaker;
      if (item.word.speaker) lastSpeaker = item.word.speaker;

      return (
        <React.Fragment key={item.word.id}>
          {showSpeaker && (
            <>
              <span className="speaker-break" />
              <span className="speaker-tag">{item.word.speaker}</span>
              <span className="speaker-break" />
            </>
          )}
          {renderWordSpan(item.word, item.isCut, activeRef)}
        </React.Fragment>
      );
    });
  };

  const renderTrimmedList = (activeRef?: React.RefObject<HTMLSpanElement | null>) => {
    if (trimmedDisplayWords.length === 0) {
      return (
        <div style={{ color: 'var(--text-muted)', padding: '24px 0' }}>
          All words are currently trimmed. Adjust VAD sliders, toggle Show cuts, or restore words in Inline/Diff view.
        </div>
      );
    }

    let lastSpeaker: string | undefined;
    return trimmedDisplayWords.map((word) => {
      const showSpeaker = word.speaker && word.speaker !== lastSpeaker;
      if (word.speaker) lastSpeaker = word.speaker;
      const isCut = showDeletedWords && Boolean(wordCutMap.get(word.id));
      return (
        <React.Fragment key={word.id}>
          {showSpeaker && (
            <>
              <span className="speaker-break" />
              <span className="speaker-tag">{word.speaker}</span>
              <span className="speaker-break" />
            </>
          )}
          {renderWordSpan(word, isCut, activeRef)}
        </React.Fragment>
      );
    });
  };

  const renderTrimmedHeader = (title: string) => (
    <div className="diff-column-header">
      <span>{title}</span>
      <div className="diff-header-actions">
        <button
          type="button"
          className={`strikethrough-toggle ${showDeletedWords ? 'active' : ''}`}
          aria-pressed={showDeletedWords}
          onClick={onToggleShowDeletedWords}
          title="Show or hide all cut words (manual deletes, VAD, and waveform cuts) and filler words (D)"
        >
          <Strikethrough size={12} />
          <span>{showDeletedWords ? 'Hide cuts' : 'Show cuts'}</span>
          {hiddenInCleanCount > 0 && (
            <span className="strikethrough-toggle-count">{hiddenInCleanCount}</span>
          )}
        </button>
        <span className="badge badge-kept">{survivingWords.length} kept</span>
      </div>
    </div>
  );

  return (
    <section className="transcript-pane">
      {/* OpenRouter STT Model & Transcription Control Bar */}
      <div className="transcribe-bar">
        <div className="toolbar-group" style={{ flex: 1, minWidth: 260 }}>
          <Mic size={14} style={{ color: 'var(--accent)', flexShrink: 0 }} />
          <select
            className="select"
            style={{ minWidth: 240, maxWidth: 360, flex: 1 }}
            value={transcribeOptions.model}
            disabled={transcribing}
            onChange={(e) =>
              onTranscribeOptionsChange({ ...transcribeOptions, model: e.target.value })
            }
            title="Select OpenRouter Speech-to-Text model"
          >
            {models.map((m) => {
              const tags: string[] = [];
              if (m.supportsWordTimestamps) tags.push('Words');
              else tags.push('Segment-only');
              if (m.supportsDiarization) tags.push('Diarize');
              if (m.pricingLabel) tags.push(m.pricingLabel);
              return (
                <option key={m.id} value={m.id}>
                  {m.name} [{tags.join(' · ')}]
                </option>
              );
            })}
          </select>

          <button
            className="btn btn-icon btn-sm"
            title="Refresh live OpenRouter STT models"
            disabled={modelsLoading}
            onClick={onRefreshModels}
          >
            <RefreshCw size={13} />
          </button>

          <select
            className="select"
            style={{ width: 120 }}
            value={transcribeOptions.language || 'auto'}
            disabled={transcribing}
            onChange={(e) =>
              onTranscribeOptionsChange({ ...transcribeOptions, language: e.target.value })
            }
            title="Spoken language hint"
          >
            {LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.label}
              </option>
            ))}
          </select>

          <label
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              fontSize: 12,
              cursor: 'pointer',
              padding: '0 4px',
            }}
            title="Request speaker labels from OpenRouter model (when supported)"
          >
            <input
              type="checkbox"
              checked={transcribeOptions.diarize}
              disabled={transcribing}
              onChange={(e) =>
                onTranscribeOptionsChange({ ...transcribeOptions, diarize: e.target.checked })
              }
            />
            Diarize
          </label>
        </div>

        <div className="toolbar-group">
          {!hasApiKey ? (
            <button className="btn btn-primary" onClick={onOpenSettings}>
              <KeyRound size={14} />
              Add OpenRouter API Key
            </button>
          ) : (
            <button
              className="btn btn-primary"
              disabled={transcribing}
              onClick={onStartTranscribe}
              title="Transcribe audio with OpenRouter (Ctrl+T)"
            >
              <Sparkles size={14} />
              {transcribing
                ? 'Transcribing...'
                : transcript
                  ? 'Re-Transcribe'
                  : 'Transcribe with OpenRouter'}
            </button>
          )}
        </div>
      </div>

      {/* Live transcription progress bar */}
      {transcribing && transcribeProgress && (
        <div
          style={{
            padding: '8px 14px',
            background: 'var(--bg-panel)',
            borderBottom: '1px solid var(--border)',
            display: 'flex',
            flexDirection: 'column',
            gap: 5,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
            <span>{transcribeProgress.message}</span>
            <span>
              Chunk {transcribeProgress.chunkIndex}/{transcribeProgress.totalChunks} ({transcribeProgress.percent}%)
            </span>
          </div>
          <div className="progress-bar-track">
            <div className="progress-bar-fill" style={{ width: `${transcribeProgress.percent}%` }} />
          </div>
        </div>
      )}

      {/* Warnings (catalog offline or segment-level estimated timings) */}
      {modelsWarning && (
        <div className="warning-banner">
          <AlertTriangle size={14} />
          <span>{modelsWarning}</span>
        </div>
      )}

      {transcript?.estimatedWordTimings && (
        <div className="warning-banner">
          <AlertTriangle size={14} />
          <span>
            This OpenRouter model returned segment-level timestamps only. Word timings were proportionally estimated — for frame-accurate word cuts, try a model badged [Words] (e.g., Whisper or Deepgram).
          </span>
        </div>
      )}

      {/* Transcript View Mode & Editing Toolbar */}
      <div className="transcript-toolbar">
        <div className="toolbar-group">
          <div className="mode-toggle-pill">
            <button
              className={`mode-toggle-btn ${viewMode === 'inline' ? 'active' : ''}`}
              onClick={() => onViewModeChange('inline')}
              title="Descript-style inline strikethroughs and clickable silence chips (Ctrl+1)"
            >
              Inline / Markup
            </button>
            <button
              className={`mode-toggle-btn ${viewMode === 'clean' ? 'active' : ''}`}
              onClick={() => onViewModeChange('clean')}
              title="Clean view showing only remaining audio text (Ctrl+2)"
            >
              Clean Edited
            </button>
            <button
              className={`mode-toggle-btn ${viewMode === 'diff' ? 'active' : ''}`}
              onClick={() => onViewModeChange('diff')}
              title="Side-by-side Original vs. Trimmed transcript (Ctrl+3)"
            >
              <Columns2 size={12} style={{ marginRight: 4, verticalAlign: '-1px' }} />
              Side-by-Side
            </button>
          </div>

          <button
            className="btn btn-icon btn-sm"
            disabled={!canUndo}
            onClick={onUndo}
            title="Undo (Ctrl+Z)"
          >
            <Undo2 size={13} />
          </button>
          <button
            className="btn btn-icon btn-sm"
            disabled={!canRedo}
            onClick={onRedo}
            title="Redo (Ctrl+Y or Ctrl+Shift+Z)"
          >
            <Redo2 size={13} />
          </button>
        </div>

        <div className="toolbar-group">
          {selectedWords.length > 0 && (
            <>
              <span className="badge badge-accent">
                {selectedWords.length} word{selectedWords.length === 1 ? '' : 's'}
              </span>
              <button
                className="btn btn-danger btn-sm"
                onClick={() => {
                  onCutWords(selectedWords, 'word');
                  onSelectWords(new Set());
                }}
                title="Remove selected words from audio (Delete)"
              >
                <Scissors size={12} />
                Cut Selected
              </button>
              <button
                className="btn btn-kept btn-sm"
                onClick={() => {
                  onKeepWords(selectedWords);
                  onSelectWords(new Set());
                }}
                title="Keep / restore selected words in audio (R)"
              >
                <Check size={12} />
                Keep Selected
              </button>
              <button
                className="btn btn-ghost btn-icon btn-sm"
                onClick={() => onSelectWords(new Set())}
                title="Clear selection (Esc)"
              >
                <X size={13} />
              </button>
            </>
          )}

          <div className="search-box" title="Find in transcript (Ctrl+F)">
            <Search size={13} style={{ color: 'var(--text-muted)' }} />
            <input
              ref={searchInputRef}
              placeholder="Find in transcript..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            {searchQuery && (
              <>
                <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  {searchMatchIds.size}
                </span>
                <button
                  className="btn btn-ghost btn-icon"
                  style={{ height: 20, width: 20 }}
                  onClick={() => setSearchQuery('')}
                >
                  <X size={12} />
                </button>
              </>
            )}
          </div>

          {searchMatchIds.size > 0 && (
            <button
              className="btn btn-danger btn-sm"
              onClick={() => {
                const matched = words.filter((w) => searchMatchIds.has(w.id));
                onCutWords(matched, 'search');
                setSearchQuery('');
              }}
            >
              <Scissors size={12} />
              Cut Matches ({searchMatchIds.size})
            </button>
          )}

          <button
            className={`btn btn-sm ${showFillerDrawer ? 'btn-primary' : ''}`}
            onClick={onToggleFillerDrawer}
            title="Highlight and remove filler words (F)"
          >
            <Highlighter size={13} />
            Fillers {activeFillerCount > 0 ? `(${activeFillerCount})` : ''}
          </button>
        </div>
      </div>

      {/* Collapsible Filler Words Drawer */}
      {showFillerDrawer && (
        <div className="filler-drawer">
          <span style={{ fontWeight: 600, fontSize: 12 }}>Filler Words:</span>
          <input
            className="input"
            style={{ flex: 1, minWidth: 200, height: 28 }}
            value={fillerInputText}
            onChange={(e) => setFillerInputText(e.target.value)}
            onBlur={() =>
              onFillerWordsChange(
                fillerInputText
                  .split(',')
                  .map((s) => s.trim().toLowerCase())
                  .filter(Boolean)
              )
            }
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                onFillerWordsChange(
                  fillerInputText
                    .split(',')
                    .map((s) => s.trim().toLowerCase())
                    .filter(Boolean)
                );
              }
            }}
            placeholder="um, uh, er, ah, hmm..."
          />
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12 }}>
            <input
              type="checkbox"
              checked={highlightFillers}
              onChange={(e) => setHighlightFillers(e.target.checked)}
            />
            Highlight
          </label>
          <button
            className="btn btn-danger btn-sm"
            disabled={activeFillerCount === 0}
            onClick={() => {
              const activeFillers = fillerWordMatches.filter((w) => !wordCutMap.get(w.id));
              onCutWords(activeFillers, 'filler');
            }}
          >
            <Scissors size={12} />
            Cut All Fillers ({activeFillerCount})
          </button>
        </div>
      )}

      {/* Main Transcript Body */}
      {!transcript ? (
        <div className="empty-stage">
          <FileText size={38} style={{ color: 'var(--text-muted)' }} />
          <div style={{ fontSize: 16, fontWeight: 600 }}>Ready to Transcribe</div>
          <div style={{ maxWidth: 460, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
            Silero VAD is already active — drag the sliders on the left to tune non-speech trimming live on the waveform, or click <strong>Transcribe with OpenRouter</strong> above to generate a word-synced transcript you can select and cut.
          </div>
          {!hasApiKey ? (
            <button className="btn btn-primary" onClick={onOpenSettings}>
              <KeyRound size={14} />
              Configure OpenRouter API Key
            </button>
          ) : (
            <button
              className="btn btn-primary"
              disabled={transcribing}
              onClick={onStartTranscribe}
              title="Transcribe audio with OpenRouter (Ctrl+T)"
            >
              <Sparkles size={14} />
              Transcribe Audio Now
            </button>
          )}
        </div>
      ) : viewMode === 'inline' ? (
        <div className="transcript-content-area">{renderInlineList(activeWordElRef)}</div>
      ) : viewMode === 'clean' ? (
        <div className="clean-view-container">
          {renderTrimmedHeader('Trimmed Result')}
          <div className="transcript-content-area">{renderTrimmedList(activeWordElRef)}</div>
        </div>
      ) : (
        <div className="diff-container">
          <div className="diff-column">
            <div className="diff-column-header">
              <span>Original Transcript (Full)</span>
              <span className="badge">{words.length} words</span>
            </div>
            <div className="diff-column-body">{renderInlineList(activeWordElRef)}</div>
          </div>
          <div className="diff-column">
            {renderTrimmedHeader('Trimmed Result')}
            <div className="diff-column-body">{renderTrimmedList(activeDiffTrimmedElRef)}</div>
          </div>
        </div>
      )}
    </section>
  );
});

TranscriptWorkspace.displayName = 'TranscriptWorkspace';
