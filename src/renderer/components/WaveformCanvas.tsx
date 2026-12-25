import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Scissors,
  Check,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
  Eye,
} from 'lucide-react';
import {
  TimeInterval,
  VadAnalysisData,
  VadConfig,
  WaveformData,
} from '@shared/types';
import { PLAYBACK_RATES } from '@shared/shortcuts';
import {
  formatClockTime,
  invertIntervals,
  mapOriginalToTrimmedTime,
} from '@shared/timelineEngine';

export interface WaveformCanvasHandle {
  zoomIn: () => void;
  zoomOut: () => void;
  resetZoom: () => void;
}

interface WaveformCanvasProps {
  waveform: WaveformData | null;
  vad: VadAnalysisData | null;
  vadConfig: VadConfig;
  keptIntervals: TimeInterval[];
  duration: number;
  currentTime: number;
  isPlaying: boolean;
  previewEdited: boolean;
  playbackRate: number;
  volume: number;
  isMuted: boolean;
  showVadCurve: boolean;
  rangeSelection: TimeInterval | null;
  onTogglePlay: () => void;
  onSeek: (timeSec: number) => void;
  onSkip: (deltaSec: number) => void;
  onTogglePreviewEdited: (edited: boolean) => void;
  onPlaybackRateChange: (rate: number) => void;
  onVolumeChange: (vol: number) => void;
  onToggleMute: () => void;
  onToggleVadCurve: () => void;
  onRangeSelectionChange: (range: TimeInterval | null) => void;
  onEdgeAdjust: (oldTime: number, newTime: number, side: 'start' | 'end') => void;
  onApplyRangeOverride: (start: number, end: number, action: 'cut' | 'keep') => void;
}

interface EdgeDragState {
  segIndex: number;
  side: 'start' | 'end';
  initialTime: number;
  currentTime: number;
  minTime: number;
  maxTime: number;
}

const RULER_HEIGHT = 22;

function chooseTickStep(visibleSec: number, widthPx: number): number {
  const minPxPerTick = 78;
  const maxTicks = Math.max(2, Math.floor(widthPx / minPxPerTick));
  const rawStep = visibleSec / maxTicks;
  const steps = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800];
  for (const s of steps) {
    if (s >= rawStep) return s;
  }
  return 3600;
}

export const WaveformCanvas = forwardRef<WaveformCanvasHandle, WaveformCanvasProps>(({
  waveform,
  vad,
  vadConfig,
  keptIntervals,
  duration,
  currentTime,
  isPlaying,
  previewEdited,
  playbackRate,
  volume,
  isMuted,
  showVadCurve,
  rangeSelection,
  onTogglePlay,
  onSeek,
  onSkip,
  onTogglePreviewEdited,
  onPlaybackRateChange,
  onVolumeChange,
  onToggleMute,
  onToggleVadCurve,
  onRangeSelectionChange,
  onEdgeAdjust,
  onApplyRangeOverride,
}, ref) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const minimapRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  const [zoom, setZoom] = useState(1);
  const [viewStart, setViewStart] = useState(0);
  const [hoverEdge, setHoverEdge] = useState<{ segIndex: number; side: 'start' | 'end' } | null>(null);
  const [edgeDrag, setEdgeDrag] = useState<EdgeDragState | null>(null);
  const [isSelectingRange, setIsSelectingRange] = useState(false);
  const rangeAnchorRef = useRef<number>(0);

  const [canvasWidth, setCanvasWidth] = useState(900);

  const visibleDuration = useMemo(() => {
    if (duration <= 0) return 1;
    return Math.max(0.5, duration / zoom);
  }, [duration, zoom]);

  const maxViewStart = Math.max(0, duration - visibleDuration);
  const clampedViewStart = Math.min(viewStart, maxViewStart);

  // Reset zoom/scroll when a new file loads
  useEffect(() => {
    setZoom(1);
    setViewStart(0);
    onRangeSelectionChange(null);
  }, [waveform, onRangeSelectionChange]);

  const applyZoomFactor = useCallback(
    (factor: number) => {
      if (duration <= 0) return;
      const playheadInView =
        currentTime >= clampedViewStart && currentTime <= clampedViewStart + visibleDuration;
      const anchorTime = playheadInView
        ? currentTime
        : clampedViewStart + visibleDuration / 2;
      const anchorFrac = (anchorTime - clampedViewStart) / Math.max(0.001, visibleDuration);

      const nextZoom = Math.max(1, Math.min(80, zoom * factor));
      const nextVis = Math.max(0.5, duration / nextZoom);
      const nextStart = Math.max(
        0,
        Math.min(duration - nextVis, anchorTime - anchorFrac * nextVis)
      );
      setZoom(nextZoom);
      setViewStart(nextStart);
    },
    [duration, currentTime, clampedViewStart, visibleDuration, zoom]
  );

  useImperativeHandle(
    ref,
    () => ({
      zoomIn: () => applyZoomFactor(1.5),
      zoomOut: () => applyZoomFactor(1 / 1.5),
      resetZoom: () => {
        setZoom(1);
        setViewStart(0);
      },
    }),
    [applyZoomFactor]
  );

  // Keep playhead in view during playback when zoomed in
  useEffect(() => {
    if (!isPlaying || zoom <= 1.01) return;
    const viewEnd = clampedViewStart + visibleDuration;
    if (currentTime > viewEnd - visibleDuration * 0.12 || currentTime < clampedViewStart) {
      const target = Math.max(0, Math.min(maxViewStart, currentTime - visibleDuration * 0.15));
      setViewStart(target);
    }
  }, [currentTime, isPlaying, zoom, clampedViewStart, visibleDuration, maxViewStart]);

  // Resize observer
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setCanvasWidth(Math.max(200, Math.floor(entry.contentRect.width)));
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const timeToX = useCallback(
    (t: number, width: number) => ((t - clampedViewStart) / visibleDuration) * width,
    [clampedViewStart, visibleDuration]
  );

  const xToTime = useCallback(
    (x: number, width: number) =>
      Math.max(0, Math.min(duration, clampedViewStart + (x / Math.max(1, width)) * visibleDuration)),
    [clampedViewStart, visibleDuration, duration]
  );

  // Preview kept intervals while actively dragging an edge
  const displayKept = useMemo(() => {
    if (!edgeDrag) return keptIntervals;
    return keptIntervals.map((seg, idx) => {
      if (idx !== edgeDrag.segIndex) return seg;
      return edgeDrag.side === 'start'
        ? { ...seg, start: edgeDrag.currentTime }
        : { ...seg, end: edgeDrag.currentTime };
    });
  }, [keptIntervals, edgeDrag]);

  const cutIntervals = useMemo(
    () => invertIntervals(displayKept, duration),
    [displayKept, duration]
  );

  // Main waveform + VAD curve + threshold lines + edges renderer
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || duration <= 0) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const height = 178;
    canvas.width = Math.floor(canvasWidth * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const styles = getComputedStyle(document.documentElement);
    const bg = styles.getPropertyValue('--canvas-bg').trim() || '#0a0d13';
    const border = styles.getPropertyValue('--border').trim() || '#2a3448';
    const textMuted = styles.getPropertyValue('--text-muted').trim() || '#6c7991';
    const keptColor = styles.getPropertyValue('--kept').trim() || '#10b981';
    const cutColor = styles.getPropertyValue('--cut').trim() || '#f43f5e';
    const vadColor = styles.getPropertyValue('--vad-curve').trim() || '#38bdf8';

    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, canvasWidth, height);

    const waveTop = RULER_HEIGHT;
    const waveHeight = height - RULER_HEIGHT;
    const waveMidY = waveTop + waveHeight / 2;

    // 1. Time ruler background & ticks
    ctx.fillStyle = 'rgba(255,255,255,0.03)';
    ctx.fillRect(0, 0, canvasWidth, RULER_HEIGHT);
    ctx.strokeStyle = border;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, RULER_HEIGHT + 0.5);
    ctx.lineTo(canvasWidth, RULER_HEIGHT + 0.5);
    ctx.stroke();

    const step = chooseTickStep(visibleDuration, canvasWidth);
    const firstTick = Math.ceil(clampedViewStart / step) * step;
    ctx.fillStyle = textMuted;
    ctx.font = '10.5px "Cascadia Mono", Consolas, monospace';
    ctx.textBaseline = 'top';
    for (let t = firstTick; t <= clampedViewStart + visibleDuration + step * 0.01; t += step) {
      const x = Math.round(timeToX(t, canvasWidth)) + 0.5;
      ctx.strokeStyle = border;
      ctx.beginPath();
      ctx.moveTo(x, RULER_HEIGHT - 6);
      ctx.lineTo(x, RULER_HEIGHT);
      ctx.stroke();
      ctx.fillText(formatClockTime(t), x + 3, 4);
    }

    // 2. Shaded cut regions
    ctx.fillStyle = 'rgba(244, 63, 94, 0.15)';
    for (const c of cutIntervals) {
      if (c.end < clampedViewStart || c.start > clampedViewStart + visibleDuration) continue;
      const x1 = Math.max(0, timeToX(c.start, canvasWidth));
      const x2 = Math.min(canvasWidth, timeToX(c.end, canvasWidth));
      ctx.fillRect(x1, waveTop, Math.max(1, x2 - x1), waveHeight);
    }

    // Center zero-line
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
    ctx.beginPath();
    ctx.moveTo(0, waveMidY);
    ctx.lineTo(canvasWidth, waveMidY);
    ctx.stroke();

    // 3. Waveform bars (colored green in kept segments, muted gray/rose in cut segments)
    if (waveform && waveform.peaks.length > 0) {
      const peaks = waveform.peaks;
      const totalPeaks = peaks.length;
      const barWidth = 2;
      const barStep = 3;

      // Build quick pointer into displayKept
      let keptPtr = 0;
      const isTimeKept = (t: number) => {
        while (keptPtr < displayKept.length && displayKept[keptPtr].end < t) {
          keptPtr++;
        }
        return (
          keptPtr < displayKept.length &&
          t >= displayKept[keptPtr].start &&
          t <= displayKept[keptPtr].end
        );
      };

      for (let x = 0; x < canvasWidth; x += barStep) {
        const t0 = xToTime(x, canvasWidth);
        const t1 = xToTime(x + barStep, canvasWidth);
        const idx0 = Math.max(0, Math.floor((t0 / duration) * totalPeaks));
        const idx1 = Math.min(totalPeaks - 1, Math.max(idx0, Math.ceil((t1 / duration) * totalPeaks)));

        let peak = 0;
        for (let i = idx0; i <= idx1; i++) {
          if (peaks[i] > peak) peak = peaks[i];
        }

        const amp = Math.max(1.5, peak * (waveHeight * 0.44));
        const kept = isTimeKept((t0 + t1) / 2);
        ctx.fillStyle = kept ? keptColor : 'rgba(244, 63, 94, 0.42)';
        ctx.fillRect(x, waveMidY - amp, barWidth, amp * 2);
      }
    }

    // 4. Silero VAD Speech Probability Overlay + Live Start/End Threshold Lines
    if (showVadCurve && vad && vad.probabilities.length > 0) {
      const probs = vad.probabilities;
      const hop = vad.hopSec;
      const startFrame = Math.max(0, Math.floor(clampedViewStart / hop) - 1);
      const endFrame = Math.min(
        probs.length - 1,
        Math.ceil((clampedViewStart + visibleDuration) / hop) + 1
      );

      // Subtle filled curve
      ctx.beginPath();
      const firstX = timeToX(startFrame * hop, canvasWidth);
      ctx.moveTo(firstX, height);

      const stride = Math.max(1, Math.floor((endFrame - startFrame) / canvasWidth));
      for (let i = startFrame; i <= endFrame; i += stride) {
        let p = probs[i];
        if (stride > 1) {
          for (let k = 1; k < stride && i + k <= endFrame; k++) {
            if (probs[i + k] > p) p = probs[i + k];
          }
        }
        const x = timeToX((i + 0.5) * hop, canvasWidth);
        const y = height - p * (waveHeight - 8) - 4;
        ctx.lineTo(x, y);
      }

      const lastX = timeToX((endFrame + 0.5) * hop, canvasWidth);
      ctx.lineTo(lastX, height);
      ctx.closePath();
      ctx.fillStyle = 'rgba(56, 189, 248, 0.11)';
      ctx.fill();

      // Stroke curve
      ctx.beginPath();
      let started = false;
      for (let i = startFrame; i <= endFrame; i += stride) {
        let p = probs[i];
        if (stride > 1) {
          for (let k = 1; k < stride && i + k <= endFrame; k++) {
            if (probs[i + k] > p) p = probs[i + k];
          }
        }
        const x = timeToX((i + 0.5) * hop, canvasWidth);
        const y = height - p * (waveHeight - 8) - 4;
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.strokeStyle = vadColor;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Horizontal Start & End Threshold Lines
      const drawThreshLine = (val: number, color: string, label: string) => {
        const y = Math.round(height - val * (waveHeight - 8) - 4) + 0.5;
        ctx.save();
        ctx.setLineDash([5, 4]);
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(canvasWidth, y);
        ctx.stroke();
        ctx.restore();

        ctx.fillStyle = color;
        ctx.font = '10px "Cascadia Mono", Consolas, monospace';
        ctx.fillText(label, 6, Math.max(waveTop + 2, y - 12));
      };

      drawThreshLine(
        vadConfig.startThreshold,
        '#34d399',
        `Start ${Math.round(vadConfig.startThreshold * 100)}%`
      );
      drawThreshLine(
        vadConfig.endThreshold,
        '#fbbf24',
        `End ${Math.round(vadConfig.endThreshold * 100)}%`
      );
    }

    // 5. Kept segment boundary handles (draggable edges)
    for (let i = 0; i < displayKept.length; i++) {
      const seg = displayKept[i];
      if (seg.end < clampedViewStart || seg.start > clampedViewStart + visibleDuration) continue;

      const drawEdge = (t: number, side: 'start' | 'end') => {
        const x = timeToX(t, canvasWidth);
        if (x < -4 || x > canvasWidth + 4) return;
        const isHot =
          (edgeDrag && edgeDrag.segIndex === i && edgeDrag.side === side) ||
          (hoverEdge && hoverEdge.segIndex === i && hoverEdge.side === side);
        ctx.strokeStyle = isHot ? '#ffffff' : keptColor;
        ctx.lineWidth = isHot ? 2.5 : 1.4;
        ctx.beginPath();
        ctx.moveTo(x, waveTop);
        ctx.lineTo(x, height);
        ctx.stroke();

        // Top handle tab
        ctx.fillStyle = isHot ? '#ffffff' : keptColor;
        ctx.fillRect(side === 'start' ? x : x - 6, waveTop, 6, 8);
      };

      drawEdge(seg.start, 'start');
      drawEdge(seg.end, 'end');
    }

    // 6. Shift-drag range selection overlay
    if (rangeSelection) {
      const x1 = timeToX(rangeSelection.start, canvasWidth);
      const x2 = timeToX(rangeSelection.end, canvasWidth);
      ctx.fillStyle = 'rgba(168, 85, 247, 0.25)';
      ctx.fillRect(x1, waveTop, Math.max(2, x2 - x1), waveHeight);
      ctx.strokeStyle = '#c084fc';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x1, waveTop + 0.5, Math.max(2, x2 - x1), waveHeight - 1);
    }

    // 7. Playhead cursor
    const playX = timeToX(currentTime, canvasWidth);
    if (playX >= 0 && playX <= canvasWidth) {
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(playX, 0);
      ctx.lineTo(playX, height);
      ctx.stroke();

      // Playhead triangle
      ctx.fillStyle = '#3b82f6';
      ctx.beginPath();
      ctx.moveTo(playX - 6, 0);
      ctx.lineTo(playX + 6, 0);
      ctx.lineTo(playX, 10);
      ctx.closePath();
      ctx.fill();
    }

    void cutColor;
  }, [
    waveform,
    vad,
    vadConfig,
    displayKept,
    cutIntervals,
    duration,
    currentTime,
    canvasWidth,
    clampedViewStart,
    visibleDuration,
    showVadCurve,
    hoverEdge,
    edgeDrag,
    rangeSelection,
    timeToX,
    xToTime,
  ]);

  // Minimap renderer
  useEffect(() => {
    const canvas = minimapRef.current;
    if (!canvas || duration <= 0) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const h = 18;
    canvas.width = Math.floor(canvasWidth * dpr);
    canvas.height = Math.floor(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctx.fillStyle = 'rgba(244, 63, 94, 0.22)';
    ctx.fillRect(0, 0, canvasWidth, h);

    ctx.fillStyle = 'rgba(16, 185, 129, 0.65)';
    for (const seg of displayKept) {
      const x1 = (seg.start / duration) * canvasWidth;
      const x2 = (seg.end / duration) * canvasWidth;
      ctx.fillRect(x1, 3, Math.max(1, x2 - x1), h - 6);
    }

    // Viewport rectangle
    const vx1 = (clampedViewStart / duration) * canvasWidth;
    const vw = (visibleDuration / duration) * canvasWidth;
    ctx.fillStyle = 'rgba(59, 130, 246, 0.22)';
    ctx.fillRect(vx1, 0, Math.max(6, vw), h);
    ctx.strokeStyle = '#60a5fa';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(vx1 + 0.5, 0.5, Math.max(6, vw) - 1, h - 1);

    // Playhead tick
    const px = (currentTime / duration) * canvasWidth;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(px - 1, 0, 2, h);
  }, [displayKept, duration, canvasWidth, clampedViewStart, visibleDuration, currentTime]);

  // Hit-test nearby kept segment edge for dragging
  const findNearestEdge = (x: number): { segIndex: number; side: 'start' | 'end' } | null => {
    let best: { segIndex: number; side: 'start' | 'end'; dist: number } | null = null;
    for (let i = 0; i < keptIntervals.length; i++) {
      const seg = keptIntervals[i];
      const sx = timeToX(seg.start, canvasWidth);
      const ex = timeToX(seg.end, canvasWidth);
      const ds = Math.abs(x - sx);
      const de = Math.abs(x - ex);
      if (ds <= 7 && (!best || ds < best.dist)) {
        best = { segIndex: i, side: 'start', dist: ds };
      }
      if (de <= 7 && (!best || de < best.dist)) {
        best = { segIndex: i, side: 'end', dist: de };
      }
    }
    return best ? { segIndex: best.segIndex, side: best.side } : null;
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (duration <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const t = xToTime(x, rect.width);

    if (e.shiftKey) {
      setIsSelectingRange(true);
      rangeAnchorRef.current = t;
      onRangeSelectionChange({ start: t, end: t });
      return;
    }

    const edge = findNearestEdge(x);
    if (edge) {
      const seg = keptIntervals[edge.segIndex];
      const prevSeg = edge.segIndex > 0 ? keptIntervals[edge.segIndex - 1] : null;
      const nextSeg = edge.segIndex < keptIntervals.length - 1 ? keptIntervals[edge.segIndex + 1] : null;

      const minTime =
        edge.side === 'start' ? (prevSeg ? prevSeg.end + 0.01 : 0) : seg.start + 0.02;
      const maxTime =
        edge.side === 'end' ? (nextSeg ? nextSeg.start - 0.01 : duration) : seg.end - 0.02;

      setEdgeDrag({
        segIndex: edge.segIndex,
        side: edge.side,
        initialTime: edge.side === 'start' ? seg.start : seg.end,
        currentTime: edge.side === 'start' ? seg.start : seg.end,
        minTime,
        maxTime,
      });
      return;
    }

    onRangeSelectionChange(null);
    onSeek(t);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (duration <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const t = xToTime(x, rect.width);

    if (edgeDrag) {
      const clamped = Math.max(edgeDrag.minTime, Math.min(edgeDrag.maxTime, t));
      setEdgeDrag({ ...edgeDrag, currentTime: clamped });
      return;
    }

    if (isSelectingRange) {
      const a = rangeAnchorRef.current;
      onRangeSelectionChange({ start: Math.min(a, t), end: Math.max(a, t) });
      return;
    }

    setHoverEdge(findNearestEdge(x));
  };

  const commitDragOrSelection = useCallback(() => {
    if (edgeDrag) {
      if (Math.abs(edgeDrag.currentTime - edgeDrag.initialTime) >= 0.005) {
        onEdgeAdjust(edgeDrag.initialTime, edgeDrag.currentTime, edgeDrag.side);
      }
      setEdgeDrag(null);
    }
    if (isSelectingRange) {
      setIsSelectingRange(false);
    }
  }, [edgeDrag, isSelectingRange, onEdgeAdjust]);

  useEffect(() => {
    if (!edgeDrag && !isSelectingRange) return;
    const onUp = () => commitDragOrSelection();
    window.addEventListener('mouseup', onUp);
    return () => window.removeEventListener('mouseup', onUp);
  }, [edgeDrag, isSelectingRange, commitDragOrSelection]);

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    if (duration <= 0) return;
    if (e.ctrlKey || Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      e.preventDefault();
      const rect = e.currentTarget.getBoundingClientRect();
      const cursorFrac = (e.clientX - rect.left) / Math.max(1, rect.width);
      const cursorTime = clampedViewStart + cursorFrac * visibleDuration;

      const factor = e.deltaY < 0 ? 1.25 : 0.8;
      const nextZoom = Math.max(1, Math.min(80, zoom * factor));
      const nextVis = Math.max(0.5, duration / nextZoom);
      const nextStart = Math.max(0, Math.min(duration - nextVis, cursorTime - cursorFrac * nextVis));

      setZoom(nextZoom);
      setViewStart(nextStart);
    } else if (Math.abs(e.deltaX) > 0) {
      e.preventDefault();
      const shift = (e.deltaX / Math.max(1, canvasWidth)) * visibleDuration;
      setViewStart(Math.max(0, Math.min(maxViewStart, clampedViewStart + shift)));
    }
  };

  const handleMinimapInteract = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (duration <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const frac = (e.clientX - rect.left) / Math.max(1, rect.width);
    const centerTime = frac * duration;
    setViewStart(Math.max(0, Math.min(maxViewStart, centerTime - visibleDuration / 2)));
  };

  const trimmedTime = useMemo(
    () => mapOriginalToTrimmedTime(currentTime, keptIntervals, vadConfig.crossfadeMs / 1000),
    [currentTime, keptIntervals, vadConfig.crossfadeMs]
  );

  const dragTipX = edgeDrag ? timeToX(edgeDrag.currentTime, canvasWidth) : 0;
  const dragDeltaMs = edgeDrag ? Math.round((edgeDrag.currentTime - edgeDrag.initialTime) * 1000) : 0;

  return (
    <div className="waveform-section">
      <div className="waveform-canvas-wrap" ref={wrapRef}>
        <canvas
          ref={canvasRef}
          className="waveform-canvas"
          style={{
            cursor: edgeDrag || hoverEdge ? 'ew-resize' : isSelectingRange ? 'crosshair' : 'pointer',
          }}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseLeave={() => {
            if (!edgeDrag) setHoverEdge(null);
          }}
          onWheel={handleWheel}
        />

        <div className="waveform-legend">
          <span>
            <i className="legend-dot" style={{ background: '#10b981' }} />
            Kept
          </span>
          <span>
            <i className="legend-dot" style={{ background: '#f43f5e' }} />
            Cut
          </span>
          {showVadCurve && (
            <span>
              <i className="legend-dot" style={{ background: '#38bdf8' }} />
              Silero VAD
            </span>
          )}
          <span style={{ opacity: 0.7 }}>Drag green edges · Shift+Drag range · Wheel zoom</span>
        </div>

        {edgeDrag && (
          <div
            className="waveform-drag-tip"
            style={{ left: Math.max(60, Math.min(canvasWidth - 60, dragTipX)) }}
          >
            {formatClockTime(edgeDrag.currentTime)} ({dragDeltaMs >= 0 ? `+${dragDeltaMs}` : dragDeltaMs} ms)
          </div>
        )}
      </div>

      <div className="waveform-minimap-row" title="Click or drag to pan zoomed waveform">
        <canvas
          ref={minimapRef}
          style={{ width: '100%', height: '100%', display: 'block' }}
          onMouseDown={handleMinimapInteract}
          onMouseMove={(e) => {
            if (e.buttons === 1) handleMinimapInteract(e);
          }}
        />
      </div>

      <div className="transport-bar">
        <div className="transport-group">
          <button
            className="btn btn-icon"
            title="Back 5 seconds (← or J)"
            onClick={() => onSkip(-5)}
          >
            <RotateCcw size={14} />
          </button>
          <button
            className="btn btn-primary"
            style={{ width: 88 }}
            onClick={onTogglePlay}
            title="Play / Pause (Space or K)"
          >
            {isPlaying ? <Pause size={14} /> : <Play size={14} />}
            {isPlaying ? 'Pause' : 'Play'}
          </button>
          <button
            className="btn btn-icon"
            title="Forward 5 seconds (→ or L)"
            onClick={() => onSkip(5)}
          >
            <RotateCw size={14} />
          </button>

          <div className="timecode-display">
            <span>
              <span className="timecode-label">Orig</span>
              {formatClockTime(currentTime)}
            </span>
            <span style={{ color: 'var(--border-strong)' }}>|</span>
            <span style={{ color: 'var(--kept)' }}>
              <span className="timecode-label">Trim</span>
              {formatClockTime(trimmedTime)}
            </span>
          </div>

          <div className="mode-toggle-pill" title="Switch playback between skipping cuts and full original audio (P)">
            <button
              className={`mode-toggle-btn ${previewEdited ? 'active' : ''}`}
              onClick={() => onTogglePreviewEdited(true)}
            >
              Preview Edited
            </button>
            <button
              className={`mode-toggle-btn ${!previewEdited ? 'active' : ''}`}
              onClick={() => onTogglePreviewEdited(false)}
            >
              Play Original
            </button>
          </div>
        </div>

        <div className="transport-group">
          {rangeSelection && rangeSelection.end - rangeSelection.start > 0.02 && (
            <>
              <button
                className="btn btn-danger btn-sm"
                title="Cut selected waveform range (Delete)"
                onClick={() => {
                  onApplyRangeOverride(rangeSelection.start, rangeSelection.end, 'cut');
                  onRangeSelectionChange(null);
                }}
              >
                <Scissors size={13} />
                Cut Range
              </button>
              <button
                className="btn btn-kept btn-sm"
                title="Keep / restore selected waveform range (R)"
                onClick={() => {
                  onApplyRangeOverride(rangeSelection.start, rangeSelection.end, 'keep');
                  onRangeSelectionChange(null);
                }}
              >
                <Check size={13} />
                Keep Range
              </button>
            </>
          )}

          <button
            className={`btn btn-sm ${showVadCurve ? 'btn-kept' : ''}`}
            onClick={onToggleVadCurve}
            title="Toggle Silero VAD speech probability curve overlay (V)"
          >
            <Eye size={13} />
            VAD Curve
          </button>

          <select
            className="select"
            style={{ height: 28, width: 72 }}
            value={playbackRate}
            onChange={(e) => onPlaybackRateChange(Number(e.target.value))}
            title="Playback speed (, / .)"
          >
            {PLAYBACK_RATES.map((r) => (
              <option key={r} value={r}>
                {r}x
              </option>
            ))}
          </select>

          <div style={{ display: 'flex', alignItems: 'center', gap: 5, width: 100 }}>
            <button
              type="button"
              className="btn btn-ghost btn-icon btn-sm"
              style={{ width: 24, height: 24, color: isMuted ? 'var(--cut)' : 'var(--text-secondary)', flexShrink: 0 }}
              onClick={onToggleMute}
              title={isMuted ? 'Unmute audio (M)' : 'Mute audio (M)'}
            >
              {isMuted || volume === 0 ? <VolumeX size={14} /> : <Volume2 size={14} />}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={isMuted ? 0 : volume}
              onChange={(e) => onVolumeChange(Number(e.target.value))}
              title="Volume (↑ / ↓)"
            />
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <button
              className="btn btn-icon btn-sm"
              title="Zoom out (-)"
              onClick={() => applyZoomFactor(1 / 1.5)}
            >
              <ZoomOut size={13} />
            </button>
            <input
              type="range"
              style={{ width: 68 }}
              min={1}
              max={40}
              step={0.5}
              value={Math.min(40, zoom)}
              onChange={(e) => setZoom(Number(e.target.value))}
              title="Waveform zoom (+ / - / 0 to reset)"
            />
            <button
              className="btn btn-icon btn-sm"
              title="Zoom in (+)"
              onClick={() => applyZoomFactor(1.5)}
            >
              <ZoomIn size={13} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
});

WaveformCanvas.displayName = 'WaveformCanvas';
