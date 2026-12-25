import React, { useState } from 'react';
import { RotateCcw, Save, Sliders, Trash2 } from 'lucide-react';
import {
  BUILTIN_VAD_PRESETS,
  DEFAULT_VAD_CONFIG,
  VadConfig,
  VadPreset,
} from '@shared/types';
import { formatClockTime } from '@shared/timelineEngine';

interface VadControlsPanelProps {
  config: VadConfig;
  customPresets: VadPreset[];
  hasTranscript: boolean;
  keptSegmentCount: number;
  originalDuration: number;
  trimmedDuration: number;
  manualOverrideCount: number;
  onChange: (next: VadConfig) => void;
  onSavePreset: (name: string, config: VadConfig) => void;
  onDeletePreset: (id: string) => void;
  onClearOverrides: () => void;
}

interface SliderSpec {
  key: keyof Omit<VadConfig, 'useTranscriptWordGaps'>;
  label: string;
  hint: string;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
}

const SLIDERS: SliderSpec[] = [
  {
    key: 'startThreshold',
    label: 'Speech Start Threshold',
    hint: 'Silero probability required to start a speech segment',
    min: 0.05,
    max: 0.95,
    step: 0.01,
    format: (v) => `${Math.round(v * 100)}%`,
  },
  {
    key: 'endThreshold',
    label: 'Speech End Threshold',
    hint: 'Hysteresis floor below which speech ends (keeps soft endings)',
    min: 0.05,
    max: 0.95,
    step: 0.01,
    format: (v) => `${Math.round(v * 100)}%`,
  },
  {
    key: 'minSilenceMs',
    label: 'Min Silence to Trim',
    hint: 'How long a pause must last before it gets cut',
    min: 50,
    max: 4000,
    step: 25,
    format: (v) => `${v} ms`,
  },
  {
    key: 'minSpeechMs',
    label: 'Min Speech Duration',
    hint: 'Ignore brief non-speech blips/clicks shorter than this',
    min: 30,
    max: 1500,
    step: 10,
    format: (v) => `${v} ms`,
  },
  {
    key: 'prePadMs',
    label: 'Pre-Speech Pad',
    hint: 'Buffer kept before speech onset so first consonants stay crisp',
    min: 0,
    max: 800,
    step: 10,
    format: (v) => `${v} ms`,
  },
  {
    key: 'postPadMs',
    label: 'Post-Speech Pad',
    hint: 'Buffer kept after speech ends so trailing syllables ring out',
    min: 0,
    max: 800,
    step: 10,
    format: (v) => `${v} ms`,
  },
  {
    key: 'mergeGapMs',
    label: 'Merge Gap Threshold',
    hint: 'Merge neighboring kept regions separated by less than this',
    min: 0,
    max: 1500,
    step: 10,
    format: (v) => `${v} ms`,
  },
  {
    key: 'crossfadeMs',
    label: 'Splice Crossfade',
    hint: 'Smooth audio crossfade at every cut point to avoid clicks',
    min: 0,
    max: 120,
    step: 1,
    format: (v) => `${v} ms`,
  },
];

export const VadControlsPanel: React.FC<VadControlsPanelProps> = ({
  config,
  customPresets,
  hasTranscript,
  keptSegmentCount,
  originalDuration,
  trimmedDuration,
  manualOverrideCount,
  onChange,
  onSavePreset,
  onDeletePreset,
  onClearOverrides,
}) => {
  const [selectedPresetId, setSelectedPresetId] = useState<string>('preset-natural');
  const [savingPreset, setSavingPreset] = useState(false);
  const [presetName, setPresetName] = useState('');

  const allPresets = [...BUILTIN_VAD_PRESETS, ...customPresets];
  const selectedPreset = allPresets.find((p) => p.id === selectedPresetId);

  const handleSliderChange = (
    key: keyof Omit<VadConfig, 'useTranscriptWordGaps'>,
    value: number
  ) => {
    const next: VadConfig = { ...config, [key]: value };
    if (key === 'startThreshold' && next.endThreshold > value) {
      next.endThreshold = value;
    }
    if (key === 'endThreshold' && value > next.startThreshold) {
      next.startThreshold = value;
    }
    setSelectedPresetId('custom');
    onChange(next);
  };

  const handleSelectPreset = (id: string) => {
    setSelectedPresetId(id);
    const found = allPresets.find((p) => p.id === id);
    if (found) {
      onChange({ ...found.config });
    }
  };

  const handleConfirmSavePreset = () => {
    const clean = presetName.trim();
    if (!clean) return;
    onSavePreset(clean, config);
    setPresetName('');
    setSavingPreset(false);
  };

  const cutDuration = Math.max(0, originalDuration - trimmedDuration);
  const savedPct = originalDuration > 0 ? Math.round((cutDuration / originalDuration) * 100) : 0;

  return (
    <aside className="vad-sidebar">
      <div className="sidebar-header">
        <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
          <Sliders size={14} style={{ color: 'var(--accent)' }} />
          Silero VAD & Trim Controls
        </span>
        <button
          className="btn btn-ghost btn-sm"
          title="Reset VAD sliders to Natural defaults"
          onClick={() => {
            setSelectedPresetId('preset-natural');
            onChange({ ...DEFAULT_VAD_CONFIG });
          }}
        >
          <RotateCcw size={12} />
          Reset
        </button>
      </div>

      <div className="sidebar-scroll">
        {/* Preset Selector */}
        <div className="form-field">
          <span className="form-label">Trimming Preset</span>
          <div className="preset-row">
            <select
              className="select"
              value={selectedPresetId}
              onChange={(e) => handleSelectPreset(e.target.value)}
            >
              <option value="custom" disabled>
                Custom (Modified)
              </option>
              <optgroup label="Built-in Presets">
                {BUILTIN_VAD_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </optgroup>
              {customPresets.length > 0 && (
                <optgroup label="Saved Presets">
                  {customPresets.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
            <button
              className="btn btn-icon"
              title="Save current settings as custom preset"
              onClick={() => setSavingPreset((v) => !v)}
            >
              <Save size={13} />
            </button>
            {selectedPreset && !selectedPreset.builtin && (
              <button
                className="btn btn-danger btn-icon"
                title="Delete selected custom preset"
                onClick={() => {
                  onDeletePreset(selectedPreset.id);
                  setSelectedPresetId('custom');
                }}
              >
                <Trash2 size={13} />
              </button>
            )}
          </div>

          {savingPreset && (
            <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
              <input
                className="input"
                style={{ flex: 1 }}
                placeholder="Preset name..."
                value={presetName}
                onChange={(e) => setPresetName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleConfirmSavePreset();
                }}
                autoFocus
              />
              <button className="btn btn-primary btn-sm" onClick={handleConfirmSavePreset}>
                Save
              </button>
            </div>
          )}
        </div>

        {/* All granular sliders */}
        {SLIDERS.map((s) => {
          const val = config[s.key];
          return (
            <div key={s.key} className="slider-control">
              <div className="slider-header">
                <span className="slider-label">{s.label}</span>
                <span className="slider-value">{s.format(val)}</span>
              </div>
              <input
                type="range"
                min={s.min}
                max={s.max}
                step={s.step}
                value={val}
                onChange={(e) => handleSliderChange(s.key, Number(e.target.value))}
              />
              <span className="slider-hint">{s.hint}</span>
            </div>
          );
        })}

        {/* Transcript word-gap toggle */}
        <label className="checkbox-row" style={{ opacity: hasTranscript ? 1 : 0.7 }}>
          <input
            type="checkbox"
            checked={config.useTranscriptWordGaps}
            onChange={(e) =>
              onChange({ ...config, useTranscriptWordGaps: e.target.checked })
            }
          />
          <div>
            <div style={{ fontWeight: 600, fontSize: 12 }}>
              Also trim transcript word gaps
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
              Cuts pauses between transcribed words exceeding Min Silence (even over room noise).
              {!hasTranscript && ' Transcribe audio first to activate.'}
            </div>
          </div>
        </label>

        {/* Live Trim Summary */}
        <div className="stats-card">
          <div className="stat-item">
            <span className="stat-label">Kept Segments</span>
            <span className="stat-val">{keptSegmentCount}</span>
          </div>
          <div className="stat-item">
            <span className="stat-label">Time Removed</span>
            <span className="stat-val" style={{ color: 'var(--kept)' }}>
              {formatClockTime(cutDuration)} ({savedPct}%)
            </span>
          </div>
          <div className="stat-item">
            <span className="stat-label">Trimmed Length</span>
            <span className="stat-val">{formatClockTime(trimmedDuration)}</span>
          </div>
          <div className="stat-item">
            <span className="stat-label">Manual Overrides</span>
            <span className="stat-val">{manualOverrideCount}</span>
          </div>
        </div>

        {manualOverrideCount > 0 && (
          <button className="btn btn-danger" onClick={onClearOverrides}>
            <Trash2 size={13} />
            Clear {manualOverrideCount} Manual Override{manualOverrideCount === 1 ? '' : 's'}
          </button>
        )}
      </div>
    </aside>
  );
};
