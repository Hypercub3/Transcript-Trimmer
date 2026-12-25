import { describe, expect, it } from 'vitest';
import {
  KEYBOARD_SHORTCUTS,
  computeSkipTargetTime,
  filterShortcuts,
  findNextKeptSegmentTime,
  findPreviousKeptSegmentTime,
} from '@shared/shortcuts';

describe('filterShortcuts', () => {
  it('returns all shortcuts when query is empty or whitespace', () => {
    expect(filterShortcuts(KEYBOARD_SHORTCUTS, '')).toHaveLength(KEYBOARD_SHORTCUTS.length);
    expect(filterShortcuts(KEYBOARD_SHORTCUTS, '   ')).toHaveLength(KEYBOARD_SHORTCUTS.length);
  });

  it('filters by descriptive text and action title', () => {
    const res = filterShortcuts(KEYBOARD_SHORTCUTS, 'strikethrough');
    expect(res.map((s) => s.id)).toContain('toggle-show-deletes');

    const backRes = filterShortcuts(KEYBOARD_SHORTCUTS, 'backward');
    const ids = backRes.map((s) => s.id);
    expect(ids).toContain('seek-back-5');
    expect(ids).toContain('seek-back-15');
    expect(ids).toContain('nudge-back-half');
  });

  it('filters by shortcut keys, symbols, and combos', () => {
    expect(filterShortcuts(KEYBOARD_SHORTCUTS, 'Ctrl+Shift+Z').map((s) => s.id)).toContain('redo');
    expect(filterShortcuts(KEYBOARD_SHORTCUTS, 'Ctrl+S').map((s) => s.id)).toContain('save-project');
    expect(filterShortcuts(KEYBOARD_SHORTCUTS, '[').map((s) => s.id)).toContain('prev-segment');
    expect(filterShortcuts(KEYBOARD_SHORTCUTS, 'Shift+Left').map((s) => s.id)).toContain('seek-back-15');
    expect(filterShortcuts(KEYBOARD_SHORTCUTS, 'ArrowRight').map((s) => s.id)).toContain('seek-forward-5');
    expect(filterShortcuts(KEYBOARD_SHORTCUTS, 'F2').map((s) => s.id)).toContain('edit-word-typo');
  });

  it('supports multi-word AND matching across description and shortcut', () => {
    const res = filterShortcuts(KEYBOARD_SHORTCUTS, 'zoom reset');
    expect(res.map((s) => s.id)).toEqual(['zoom-reset']);

    const comboAndDesc = filterShortcuts(KEYBOARD_SHORTCUTS, 'alt 0.5');
    expect(comboAndDesc.map((s) => s.id)).toEqual(['nudge-back-half', 'nudge-forward-half']);
  });

  it('returns empty array when nothing matches', () => {
    expect(filterShortcuts(KEYBOARD_SHORTCUTS, 'nonexistent-xyz-123')).toEqual([]);
  });
});

describe('segment navigation helpers', () => {
  const kept = [
    { start: 2, end: 10 },
    { start: 20, end: 30 },
    { start: 40, end: 50 },
  ];

  it('jumps to previous kept segment start with playback tolerance', () => {
    expect(findPreviousKeptSegmentTime(45, kept)).toBe(40);
    expect(findPreviousKeptSegmentTime(40.1, kept)).toBe(20);
    expect(findPreviousKeptSegmentTime(20.0, kept)).toBe(2);
    expect(findPreviousKeptSegmentTime(1, kept)).toBe(2);
  });

  it('jumps to next kept segment start or final segment end', () => {
    expect(findNextKeptSegmentTime(0, kept, 60)).toBe(2);
    expect(findNextKeptSegmentTime(2, kept, 60)).toBe(20);
    expect(findNextKeptSegmentTime(25, kept, 60)).toBe(40);
    expect(findNextKeptSegmentTime(42, kept, 60)).toBe(50);
  });
});

describe('computeSkipTargetTime', () => {
  const kept = [
    { start: 0, end: 20 },
    { start: 30, end: 50 },
  ];

  it('steps through kept intervals seamlessly in Preview Edited mode', () => {
    // Forward across a 10s cut: 2s left in [0,20] + 3s into [30,50] = 33s
    expect(computeSkipTargetTime(18, 5, 60, kept, true, true)).toBe(33);
    // Backward across a 10s cut: 1s left in [30,50] + 4s back into [0,20] = 16s
    expect(computeSkipTargetTime(31, -5, 60, kept, true, true)).toBe(16);
    // Rewinding past the beginning clamps to first kept start
    expect(computeSkipTargetTime(2, -5, 60, kept, true, false)).toBe(0);
    // Forwarding past the end clamps to last kept end
    expect(computeSkipTargetTime(48, 5, 60, kept, true, false)).toBe(50);
  });

  it('uses raw timeline math in Play Original mode or paused fine nudge', () => {
    expect(computeSkipTargetTime(18, 5, 60, kept, false, true)).toBe(23);
    expect(computeSkipTargetTime(26, -0.5, 60, kept, true, false)).toBe(25.5);
  });
});
