export type ShortcutCategory =
  | 'Navigation (Back & Forward)'
  | 'Playback'
  | 'Transcript & Editing'
  | 'Waveform & View'
  | 'Files & Workflow';

export interface ShortcutDefinition {
  id: string;
  category: ShortcutCategory;
  keys: string[];
  altKeys?: string[];
  title: string;
  description: string;
  keywords?: string[];
}

export const SHORTCUT_CATEGORIES: ShortcutCategory[] = [
  'Navigation (Back & Forward)',
  'Playback',
  'Transcript & Editing',
  'Waveform & View',
  'Files & Workflow',
];

export const KEYBOARD_SHORTCUTS: ShortcutDefinition[] = [
  // Navigation (Back & Forward)
  {
    id: 'seek-back-5',
    category: 'Navigation (Back & Forward)',
    keys: ['←'],
    altKeys: ['J'],
    title: 'Move backward 5 seconds',
    description: 'Rewind the playhead backward by 5 seconds.',
    keywords: ['back', 'rewind', 'skip', 'left', 'arrow', 'arrowleft', 'seek', 'shuttle'],
  },
  {
    id: 'seek-forward-5',
    category: 'Navigation (Back & Forward)',
    keys: ['→'],
    altKeys: ['L'],
    title: 'Move forward 5 seconds',
    description: 'Advance the playhead forward by 5 seconds.',
    keywords: ['forward', 'ahead', 'skip', 'right', 'arrow', 'arrowright', 'seek', 'shuttle'],
  },
  {
    id: 'seek-back-15',
    category: 'Navigation (Back & Forward)',
    keys: ['Shift', '←'],
    title: 'Jump backward 15 seconds',
    description: 'Jump backward by 15 seconds for faster scrubbing.',
    keywords: ['back', 'rewind', 'large', 'jump', 'left', 'arrowleft', 'seek'],
  },
  {
    id: 'seek-forward-15',
    category: 'Navigation (Back & Forward)',
    keys: ['Shift', '→'],
    title: 'Jump forward 15 seconds',
    description: 'Jump forward by 15 seconds for faster scrubbing.',
    keywords: ['forward', 'ahead', 'large', 'jump', 'right', 'arrowright', 'seek'],
  },
  {
    id: 'nudge-back-half',
    category: 'Navigation (Back & Forward)',
    keys: ['Alt', '←'],
    title: 'Fine nudge backward 0.5 seconds',
    description: 'Nudge the playhead backward by 0.5 seconds for precise cut inspection.',
    keywords: ['back', 'fine', 'nudge', 'small', 'left', 'arrowleft', 'seek', '500ms'],
  },
  {
    id: 'nudge-forward-half',
    category: 'Navigation (Back & Forward)',
    keys: ['Alt', '→'],
    title: 'Fine nudge forward 0.5 seconds',
    description: 'Nudge the playhead forward by 0.5 seconds for precise cut inspection.',
    keywords: ['forward', 'fine', 'nudge', 'small', 'right', 'arrowright', 'seek', '500ms'],
  },
  {
    id: 'prev-segment',
    category: 'Navigation (Back & Forward)',
    keys: ['['],
    title: 'Jump to previous kept segment',
    description: 'Move the playhead to the start of the previous kept speech segment.',
    keywords: ['back', 'previous', 'segment', 'clip', 'cut', 'boundary', 'bracket'],
  },
  {
    id: 'next-segment',
    category: 'Navigation (Back & Forward)',
    keys: [']'],
    title: 'Jump to next kept segment',
    description: 'Move the playhead to the start of the next kept speech segment.',
    keywords: ['forward', 'next', 'segment', 'clip', 'cut', 'boundary', 'bracket'],
  },
  {
    id: 'jump-start',
    category: 'Navigation (Back & Forward)',
    keys: ['Home'],
    title: 'Jump to start of audio',
    description: 'Move the playhead to the very beginning (0:00).',
    keywords: ['beginning', 'start', 'rewind', 'zero', 'first'],
  },
  {
    id: 'jump-end',
    category: 'Navigation (Back & Forward)',
    keys: ['End'],
    title: 'Jump to end of audio',
    description: 'Move the playhead to the end of the recording.',
    keywords: ['finish', 'end', 'last'],
  },

  // Playback
  {
    id: 'play-pause',
    category: 'Playback',
    keys: ['Space'],
    altKeys: ['K'],
    title: 'Play / Pause',
    description: 'Start or pause audio playback (K also works as J/K/L shuttle pause).',
    keywords: ['play', 'pause', 'toggle', 'stop', 'resume', 'shuttle', 'spacebar'],
  },
  {
    id: 'toggle-preview-mode',
    category: 'Playback',
    keys: ['P'],
    title: 'Toggle Preview Edited / Play Original',
    description: 'Switch between skipping over cuts in real time and playing uncut original audio.',
    keywords: ['preview', 'edited', 'original', 'skip', 'cuts', 'mode', 'playback'],
  },
  {
    id: 'speed-down',
    category: 'Playback',
    keys: [','],
    altKeys: ['<'],
    title: 'Decrease playback speed',
    description: 'Step playback rate slower (down to 0.5x).',
    keywords: ['speed', 'slower', 'rate', 'tempo', 'comma', 'less'],
  },
  {
    id: 'speed-up',
    category: 'Playback',
    keys: ['.'],
    altKeys: ['>'],
    title: 'Increase playback speed',
    description: 'Step playback rate faster (up to 2.5x).',
    keywords: ['speed', 'faster', 'rate', 'tempo', 'period', 'dot', 'greater'],
  },
  {
    id: 'mute-toggle',
    category: 'Playback',
    keys: ['M'],
    title: 'Mute / Unmute audio',
    description: 'Silence or restore playback audio volume.',
    keywords: ['mute', 'unmute', 'silence', 'sound', 'audio', 'volume'],
  },
  {
    id: 'volume-up',
    category: 'Playback',
    keys: ['↑'],
    title: 'Volume up (+10%)',
    description: 'Increase playback volume by 10%.',
    keywords: ['volume', 'louder', 'sound', 'up', 'arrow', 'arrowup'],
  },
  {
    id: 'volume-down',
    category: 'Playback',
    keys: ['↓'],
    title: 'Volume down (-10%)',
    description: 'Decrease playback volume by 10%.',
    keywords: ['volume', 'quieter', 'softer', 'sound', 'down', 'arrow', 'arrowdown'],
  },

  // Transcript & Editing
  {
    id: 'cut-selection',
    category: 'Transcript & Editing',
    keys: ['Delete'],
    altKeys: ['Backspace'],
    title: 'Cut selected words or waveform range',
    description: 'Remove the currently selected transcript words or Shift-dragged waveform range from the audio.',
    keywords: ['cut', 'delete', 'remove', 'trim', 'words', 'range', 'waveform', 'del'],
  },
  {
    id: 'restore-selection',
    category: 'Transcript & Editing',
    keys: ['R'],
    title: 'Restore / Keep selected words or range',
    description: 'Keep or restore the currently selected transcript words or Shift-dragged waveform range.',
    keywords: ['restore', 'keep', 'uncut', 'recover', 'words', 'range', 'waveform'],
  },
  {
    id: 'edit-word-typo',
    category: 'Transcript & Editing',
    keys: ['F2'],
    title: 'Edit selected word inline',
    description: 'Fix a typo on the currently selected transcript word without changing audio timing.',
    keywords: ['edit', 'rename', 'typo', 'spelling', 'text', 'word'],
  },
  {
    id: 'undo',
    category: 'Transcript & Editing',
    keys: ['Ctrl', 'Z'],
    title: 'Undo',
    description: 'Step backward through up to 60 timeline, VAD, and transcript edits.',
    keywords: ['undo', 'revert', 'history'],
  },
  {
    id: 'redo',
    category: 'Transcript & Editing',
    keys: ['Ctrl', 'Y'],
    altKeys: ['Ctrl', 'Shift', 'Z'],
    title: 'Redo',
    description: 'Re-apply the most recently undone edit.',
    keywords: ['redo', 'history'],
  },
  {
    id: 'find-transcript',
    category: 'Transcript & Editing',
    keys: ['Ctrl', 'F'],
    title: 'Find in transcript',
    description: 'Focus the transcript search box to find words or phrases and optionally cut all matches.',
    keywords: ['find', 'search', 'filter', 'match', 'phrase'],
  },
  {
    id: 'toggle-show-deletes',
    category: 'Transcript & Editing',
    keys: ['D'],
    title: 'Show / Hide all cut words (strikethroughs)',
    description: 'Show or hide all filtered/cut words (manual deletes, VAD, and waveform cuts) as strikethroughs in Clean Edited and Side-by-Side views.',
    keywords: ['deletes', 'deleted', 'cut', 'cuts', 'filtered', 'strikethrough', 'show', 'hide', 'clean', 'diff'],
  },
  {
    id: 'toggle-fillers',
    category: 'Transcript & Editing',
    keys: ['F'],
    title: 'Toggle Filler Words drawer',
    description: 'Open or close the Filler Words drawer to customize and cut filler words (um, uh, etc.).',
    keywords: ['fillers', 'um', 'uh', 'highlight', 'drawer', 'remove'],
  },
  {
    id: 'escape-cancel',
    category: 'Transcript & Editing',
    keys: ['Esc'],
    title: 'Close modal or clear selection',
    description: 'Close an open dialog, clear word or waveform range selection, or close the fillers drawer.',
    keywords: ['escape', 'close', 'cancel', 'clear', 'deselect', 'dismiss'],
  },

  // Waveform & View
  {
    id: 'zoom-in',
    category: 'Waveform & View',
    keys: ['+'],
    altKeys: ['='],
    title: 'Zoom waveform in',
    description: 'Magnify the waveform centered around the playhead (up to 80x).',
    keywords: ['zoom', 'in', 'magnify', 'closer', 'waveform', 'plus', 'equals'],
  },
  {
    id: 'zoom-out',
    category: 'Waveform & View',
    keys: ['-'],
    title: 'Zoom waveform out',
    description: 'Zoom the waveform back out toward the full timeline.',
    keywords: ['zoom', 'out', 'wider', 'waveform', 'minus', 'dash'],
  },
  {
    id: 'zoom-reset',
    category: 'Waveform & View',
    keys: ['0'],
    title: 'Reset waveform zoom (1x)',
    description: 'Reset the waveform zoom to fit the entire recording.',
    keywords: ['zoom', 'reset', 'fit', 'full', '1x', 'zero', 'waveform'],
  },
  {
    id: 'toggle-vad-curve',
    category: 'Waveform & View',
    keys: ['V'],
    title: 'Toggle Silero VAD curve overlay',
    description: 'Show or hide the speech probability curve and Start/End threshold lines on the waveform.',
    keywords: ['vad', 'curve', 'overlay', 'speech', 'probability', 'threshold', 'silero'],
  },
  {
    id: 'view-inline',
    category: 'Waveform & View',
    keys: ['Ctrl', '1'],
    title: 'Inline / Markup transcript view',
    description: 'Switch to Descript-style inline view with struck-through cuts and clickable silence chips.',
    keywords: ['view', 'inline', 'markup', 'chips', 'descript'],
  },
  {
    id: 'view-clean',
    category: 'Waveform & View',
    keys: ['Ctrl', '2'],
    title: 'Clean Edited transcript view',
    description: 'Switch to clean view showing only the surviving audio text.',
    keywords: ['view', 'clean', 'edited', 'trimmed', 'result'],
  },
  {
    id: 'view-diff',
    category: 'Waveform & View',
    keys: ['Ctrl', '3'],
    title: 'Side-by-Side Diff view',
    description: 'Compare the full original transcript alongside the trimmed result.',
    keywords: ['view', 'diff', 'side', 'compare', 'split'],
  },
  {
    id: 'toggle-theme',
    category: 'Waveform & View',
    keys: ['Ctrl', 'Shift', 'L'],
    title: 'Toggle Light / Dark theme',
    description: 'Switch the application appearance between Dark Studio and Light Theme.',
    keywords: ['theme', 'dark', 'light', 'appearance', 'mode', 'color'],
  },

  // Files & Workflow
  {
    id: 'open-media',
    category: 'Files & Workflow',
    keys: ['Ctrl', 'O'],
    title: 'Open Audio / Video file',
    description: 'Import an audio or video file for Silero VAD analysis and trimming.',
    keywords: ['open', 'import', 'media', 'audio', 'video', 'file'],
  },
  {
    id: 'open-project',
    category: 'Files & Workflow',
    keys: ['Ctrl', 'Shift', 'O'],
    title: 'Open Project (.ttrim)',
    description: 'Reopen a saved Transcript Trimmer project without re-running VAD or transcription.',
    keywords: ['open', 'project', 'ttrim', 'load'],
  },
  {
    id: 'save-project',
    category: 'Files & Workflow',
    keys: ['Ctrl', 'S'],
    title: 'Save Project (.ttrim)',
    description: 'Save your VAD settings, manual overrides, waveform, and transcript to a .ttrim file.',
    keywords: ['save', 'project', 'ttrim', 'store'],
  },
  {
    id: 'transcribe',
    category: 'Files & Workflow',
    keys: ['Ctrl', 'T'],
    title: 'Transcribe with OpenRouter',
    description: 'Start or re-run speech-to-text transcription using the selected OpenRouter model.',
    keywords: ['transcribe', 'stt', 'speech', 'openrouter', 'whisper', 'text'],
  },
  {
    id: 'export',
    category: 'Files & Workflow',
    keys: ['Ctrl', 'E'],
    title: 'Export Trimmed Audio & Transcripts',
    description: 'Open the Export dialog to render trimmed audio and re-timed TXT, SRT, VTT, or JSON files.',
    keywords: ['export', 'render', 'mp3', 'wav', 'srt', 'vtt', 'subtitles', 'output'],
  },
  {
    id: 'settings',
    category: 'Files & Workflow',
    keys: ['Ctrl', ','],
    title: 'Open Settings',
    description: 'Configure your OpenRouter API key, default filler words, theme, and system media engines.',
    keywords: ['settings', 'preferences', 'api', 'key', 'config', 'comma'],
  },
  {
    id: 'shortcuts-reference',
    category: 'Files & Workflow',
    keys: ['?'],
    altKeys: ['Ctrl', '/'],
    title: 'Keyboard Shortcuts reference',
    description: 'Open this searchable keyboard shortcuts reference window.',
    keywords: ['shortcuts', 'hotkeys', 'keys', 'help', 'reference', 'cheat', 'question', 'slash'],
  },
];

const KEY_SYNONYMS: Record<string, string[]> = {
  '←': ['left', 'arrowleft', 'left arrow', 'arrow'],
  '→': ['right', 'arrowright', 'right arrow', 'arrow'],
  '↑': ['up', 'arrowup', 'up arrow', 'arrow'],
  '↓': ['down', 'arrowdown', 'down arrow', 'arrow'],
  Esc: ['escape'],
  Delete: ['del'],
  Space: ['spacebar'],
  '+': ['plus', 'equals', '='],
  '=': ['equals', 'plus', '+'],
  '-': ['minus', 'dash', 'hyphen'],
  ',': ['comma', '<'],
  '.': ['period', 'dot', '>'],
  '<': ['less', 'comma', ','],
  '>': ['greater', 'period', '.'],
  '[': ['left bracket', 'open bracket', 'bracket'],
  ']': ['right bracket', 'close bracket', 'bracket'],
  '?': ['question', 'question mark', 'help'],
  '/': ['slash', 'forward slash'],
};

function expandKeysForSearch(keys?: string[]): string[] {
  if (!keys || keys.length === 0) return [];
  const parts: string[] = [keys.join('+'), keys.join(' ')];
  for (const k of keys) {
    parts.push(k);
    const syns = KEY_SYNONYMS[k];
    if (syns) parts.push(...syns);
  }
  // Also include normalized combo strings like "Shift+Left", "Ctrl+Shift+Z", "Alt+Right"
  if (keys.length > 1) {
    const normalized = keys.map((k) => {
      if (k === '←') return 'Left';
      if (k === '→') return 'Right';
      if (k === '↑') return 'Up';
      if (k === '↓') return 'Down';
      return k;
    });
    parts.push(normalized.join('+'), normalized.join(' '));
  }
  return parts;
}

export function buildShortcutSearchText(shortcut: ShortcutDefinition): string {
  return [
    shortcut.title,
    shortcut.description,
    shortcut.category,
    ...(shortcut.keywords ?? []),
    ...expandKeysForSearch(shortcut.keys),
    ...expandKeysForSearch(shortcut.altKeys),
  ]
    .join(' ')
    .toLowerCase();
}

export function filterShortcuts(
  shortcuts: ShortcutDefinition[],
  query: string
): ShortcutDefinition[] {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) return shortcuts;
  const tokens = trimmed.split(/\s+/).filter(Boolean);
  return shortcuts.filter((shortcut) => {
    const haystack = buildShortcutSearchText(shortcut);
    return tokens.every((token) => haystack.includes(token));
  });
}

export const PLAYBACK_RATES = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5] as const;

export function findPreviousKeptSegmentTime(
  currentTime: number,
  keptIntervals: { start: number; end: number }[]
): number {
  if (keptIntervals.length === 0) return 0;
  for (let i = keptIntervals.length - 1; i >= 0; i--) {
    if (keptIntervals[i].start < currentTime - 0.15) {
      return keptIntervals[i].start;
    }
  }
  return keptIntervals[0].start;
}

export function findNextKeptSegmentTime(
  currentTime: number,
  keptIntervals: { start: number; end: number }[],
  duration: number
): number {
  if (keptIntervals.length === 0) return duration;
  for (let i = 0; i < keptIntervals.length; i++) {
    if (keptIntervals[i].start > currentTime + 0.05) {
      return keptIntervals[i].start;
    }
  }
  return keptIntervals[keptIntervals.length - 1].end;
}

/**
 * Compute the new playhead position when skipping forward/backward by deltaSec.
 * In Preview Edited mode, walks along kept speech intervals so skipping never gets
 * trapped inside long cut regions.
 */
export function computeSkipTargetTime(
  currentTime: number,
  deltaSec: number,
  duration: number,
  keptIntervals: { start: number; end: number }[],
  previewEdited: boolean,
  isPlaying = false
): number {
  const clamp = (t: number) => Math.max(0, Math.min(duration, t));
  if (
    !previewEdited ||
    keptIntervals.length === 0 ||
    (!isPlaying && Math.abs(deltaSec) < 1)
  ) {
    return clamp(currentTime + deltaSec);
  }

  if (deltaSec > 0) {
    let remaining = deltaSec;
    for (let i = 0; i < keptIntervals.length; i++) {
      const seg = keptIntervals[i];
      if (seg.end <= currentTime) continue;
      const segStart = Math.max(seg.start, currentTime);
      const avail = seg.end - segStart;
      if (remaining <= avail) {
        return clamp(segStart + remaining);
      }
      remaining -= avail;
    }
    return clamp(keptIntervals[keptIntervals.length - 1].end);
  }

  if (deltaSec < 0) {
    let remaining = -deltaSec;
    for (let i = keptIntervals.length - 1; i >= 0; i--) {
      const seg = keptIntervals[i];
      if (seg.start >= currentTime) continue;
      const segEnd = Math.min(seg.end, currentTime);
      const avail = segEnd - seg.start;
      if (remaining <= avail) {
        return clamp(segEnd - remaining);
      }
      remaining -= avail;
    }
    return clamp(keptIntervals[0].start);
  }

  return clamp(currentTime);
}
