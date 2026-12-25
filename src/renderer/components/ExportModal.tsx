import React, { useState } from 'react';
import { CheckCircle2, Download, FolderOpen, X } from 'lucide-react';
import {
  AudioExportFormat,
  ExportOptions,
  ExportProgress,
  ExportResult,
} from '@shared/types';
import { formatClockTime } from '@shared/timelineEngine';

interface ExportModalProps {
  fileName: string;
  defaultCrossfadeMs: number;
  hasTranscript: boolean;
  keptSegmentCount: number;
  trimmedDuration: number;
  exporting: boolean;
  progress: ExportProgress | null;
  result: ExportResult | null;
  error: string | null;
  onClose: () => void;
  onStartExport: (options: Omit<ExportOptions, 'outputPath'>) => void;
  onShowInFolder: (filePath: string) => void;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  fileName,
  defaultCrossfadeMs,
  hasTranscript,
  keptSegmentCount,
  trimmedDuration,
  exporting,
  progress,
  result,
  error,
  onClose,
  onStartExport,
  onShowInFolder,
}) => {
  const [format, setFormat] = useState<AudioExportFormat>('mp3');
  const [bitrateKbps, setBitrateKbps] = useState(192);
  const [crossfadeMs, setCrossfadeMs] = useState(defaultCrossfadeMs);
  const [normalizeLoudness, setNormalizeLoudness] = useState(false);
  const [targetLufs, setTargetLufs] = useState(-16);
  const [exportTxt, setExportTxt] = useState(hasTranscript);
  const [exportSrt, setExportSrt] = useState(hasTranscript);
  const [exportVtt, setExportVtt] = useState(false);
  const [exportJson, setExportJson] = useState(false);

  const isLossy = format === 'mp3' || format === 'm4a' || format === 'ogg';

  return (
    <div className="modal-backdrop" onClick={!exporting ? onClose : undefined}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Download size={16} style={{ color: 'var(--accent)' }} />
            Export Trimmed Audio & Transcripts
          </span>
          <button className="btn btn-ghost btn-icon" disabled={exporting} onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          <div className="stats-card">
            <div className="stat-item">
              <span className="stat-label">Source File</span>
              <span className="stat-val" style={{ fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {fileName}
              </span>
            </div>
            <div className="stat-item">
              <span className="stat-label">Output Length</span>
              <span className="stat-val" style={{ color: 'var(--kept)' }}>
                {formatClockTime(trimmedDuration)} ({keptSegmentCount} clips)
              </span>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div className="form-field">
              <label className="form-label">Audio Format</label>
              <select
                className="select"
                value={format}
                disabled={exporting}
                onChange={(e) => setFormat(e.target.value as AudioExportFormat)}
              >
                <option value="mp3">MP3 (Compatible)</option>
                <option value="wav">WAV (Lossless PCM)</option>
                <option value="m4a">M4A (AAC)</option>
                <option value="flac">FLAC (Lossless Compressed)</option>
                <option value="ogg">OGG (Vorbis)</option>
              </select>
            </div>

            <div className="form-field">
              <label className="form-label">
                {isLossy ? 'Bitrate (kbps)' : 'Bitrate'}
              </label>
              <select
                className="select"
                value={bitrateKbps}
                disabled={exporting || !isLossy}
                onChange={(e) => setBitrateKbps(Number(e.target.value))}
              >
                <option value={128}>128 kbps</option>
                <option value={192}>192 kbps (Recommended)</option>
                <option value={256}>256 kbps</option>
                <option value={320}>320 kbps</option>
              </select>
            </div>
          </div>

          <div className="slider-control">
            <div className="slider-header">
              <span className="slider-label">Splice Crossfade</span>
              <span className="slider-value">{crossfadeMs} ms</span>
            </div>
            <input
              type="range"
              min={0}
              max={120}
              step={1}
              disabled={exporting}
              value={crossfadeMs}
              onChange={(e) => setCrossfadeMs(Number(e.target.value))}
            />
          </div>

          <label className="checkbox-row">
            <input
              type="checkbox"
              disabled={exporting}
              checked={normalizeLoudness}
              onChange={(e) => setNormalizeLoudness(e.target.checked)}
            />
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 600, fontSize: 12.5 }}>
                Normalize Audio Loudness (EBU R128 / LUFS)
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
                Levels overall volume using FFmpeg loudnorm filter.
              </div>
              {normalizeLoudness && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8 }}>
                  <span style={{ fontSize: 11.5 }}>Target:</span>
                  <select
                    className="select"
                    style={{ height: 26 }}
                    value={targetLufs}
                    onChange={(e) => setTargetLufs(Number(e.target.value))}
                  >
                    <option value={-14}>-14 LUFS (YouTube / Streaming)</option>
                    <option value={-16}>-16 LUFS (Podcasts — Recommended)</option>
                    <option value={-19}>-19 LUFS (Mono Speech)</option>
                    <option value={-23}>-23 LUFS (Broadcast)</option>
                  </select>
                </div>
              )}
            </div>
          </label>

          <div className="form-field">
            <span className="form-label">
              Re-timed Transcript Exports (timestamps recalculated to trimmed audio)
            </span>
            {!hasTranscript ? (
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                Transcribe the recording first to export re-timed TXT, SRT, VTT, or JSON files.
              </div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <label className="checkbox-row" style={{ padding: '6px 10px' }}>
                  <input
                    type="checkbox"
                    disabled={exporting}
                    checked={exportTxt}
                    onChange={(e) => setExportTxt(e.target.checked)}
                  />
                  <span>Plain Text (.txt)</span>
                </label>
                <label className="checkbox-row" style={{ padding: '6px 10px' }}>
                  <input
                    type="checkbox"
                    disabled={exporting}
                    checked={exportSrt}
                    onChange={(e) => setExportSrt(e.target.checked)}
                  />
                  <span>SubRip Subtitles (.srt)</span>
                </label>
                <label className="checkbox-row" style={{ padding: '6px 10px' }}>
                  <input
                    type="checkbox"
                    disabled={exporting}
                    checked={exportVtt}
                    onChange={(e) => setExportVtt(e.target.checked)}
                  />
                  <span>WebVTT (.vtt)</span>
                </label>
                <label className="checkbox-row" style={{ padding: '6px 10px' }}>
                  <input
                    type="checkbox"
                    disabled={exporting}
                    checked={exportJson}
                    onChange={(e) => setExportJson(e.target.checked)}
                  />
                  <span>Word-Timed JSON (.json)</span>
                </label>
              </div>
            )}
          </div>

          {exporting && progress && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                <span>{progress.message}</span>
                <span>{progress.percent}%</span>
              </div>
              <div className="progress-bar-track">
                <div className="progress-bar-fill" style={{ width: `${progress.percent}%` }} />
              </div>
            </div>
          )}

          {error && (
            <div
              style={{
                padding: '8px 12px',
                borderRadius: 8,
                background: 'var(--cut-soft)',
                color: 'var(--cut)',
                fontSize: 12,
              }}
            >
              {error}
            </div>
          )}

          {result && (
            <div
              style={{
                padding: '10px 12px',
                borderRadius: 8,
                background: 'var(--kept-soft)',
                border: '1px solid rgba(16,185,129,0.35)',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--kept)', fontWeight: 600 }}>
                <CheckCircle2 size={15} />
                Export complete ({formatClockTime(result.trimmedDuration)})
              </div>
              <div style={{ fontSize: 11.5, wordBreak: 'break-all', color: 'var(--text-secondary)' }}>
                Audio: {result.audioPath}
                {result.transcriptPaths.length > 0 && (
                  <div style={{ marginTop: 4 }}>
                    Transcripts: {result.transcriptPaths.map((p) => p.split(/[\\/]/).pop()).join(', ')}
                  </div>
                )}
              </div>
              <div>
                <button
                  className="btn btn-kept btn-sm"
                  onClick={() => onShowInFolder(result.audioPath)}
                >
                  <FolderOpen size={13} />
                  Show in Explorer
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button className="btn" disabled={exporting} onClick={onClose}>
            Close
          </button>
          <button
            className="btn btn-primary"
            disabled={exporting || keptSegmentCount === 0}
            onClick={() =>
              onStartExport({
                format,
                bitrateKbps: isLossy ? bitrateKbps : undefined,
                crossfadeMs,
                normalizeLoudness,
                targetLufs,
                exportTranscripts: {
                  txt: hasTranscript && exportTxt,
                  srt: hasTranscript && exportSrt,
                  vtt: hasTranscript && exportVtt,
                  json: hasTranscript && exportJson,
                },
              })
            }
          >
            <Download size={14} />
            {exporting ? 'Exporting...' : 'Choose Location & Export'}
          </button>
        </div>
      </div>
    </div>
  );
};
