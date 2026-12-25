import React, { useState } from 'react';
import { CheckCircle2, KeyRound, RefreshCw, ShieldCheck, Trash2, X } from 'lucide-react';
import { AppSettings, StartupBehavior } from '@shared/types';

interface SettingsModalProps {
  settings: AppSettings;
  onClose: () => void;
  onSaveApiKey: (apiKey: string) => Promise<void>;
  onSaveSettings: (patch: {
    defaultFillerWords?: string[];
    theme?: 'dark' | 'light';
    startupBehavior?: StartupBehavior;
  }) => Promise<void>;
  onTestOpenRouter: () => Promise<{ ok: boolean; message: string }>;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  onClose,
  onSaveApiKey,
  onSaveSettings,
  onTestOpenRouter,
}) => {
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [fillerText, setFillerText] = useState(settings.defaultFillerWords.join(', '));
  const [theme, setTheme] = useState<'dark' | 'light'>(settings.theme);
  const [startupBehavior, setStartupBehavior] = useState<StartupBehavior>(
    settings.startupBehavior
  );
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  const handleSaveKey = async () => {
    if (!apiKeyInput.trim()) return;
    setSaving(true);
    try {
      await onSaveApiKey(apiKeyInput.trim());
      setApiKeyInput('');
      setTestResult({ ok: true, message: 'API key encrypted and saved with Windows DPAPI.' });
    } finally {
      setSaving(false);
    }
  };

  const handleClearKey = async () => {
    setSaving(true);
    try {
      await onSaveApiKey('');
      setTestResult(null);
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    try {
      const res = await onTestOpenRouter();
      setTestResult(res);
    } finally {
      setTesting(false);
    }
  };

  const handleSavePrefs = async () => {
    const parsedFillers = fillerText
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    await onSaveSettings({
      defaultFillerWords: parsedFillers.length > 0 ? parsedFillers : settings.defaultFillerWords,
      theme,
      startupBehavior,
    });
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <KeyRound size={16} style={{ color: 'var(--accent)' }} />
            Settings & OpenRouter API
          </span>
          <button className="btn btn-ghost btn-icon" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          <div className="form-field">
            <span className="form-label">OpenRouter API Key</span>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '8px 10px',
                borderRadius: 8,
                background: 'var(--bg-panel-alt)',
                border: '1px solid var(--border)',
                fontSize: 12,
              }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <ShieldCheck
                  size={15}
                  style={{ color: settings.hasApiKey ? 'var(--kept)' : 'var(--warn)' }}
                />
                {settings.apiKeySource === 'stored' &&
                  'Stored securely (encrypted via Windows DPAPI)'}
                {settings.apiKeySource === 'env' &&
                  'Loaded from OPENROUTER_API_KEY environment variable'}
                {settings.apiKeySource === 'none' && 'Not configured yet'}
              </span>
              {settings.apiKeySource === 'stored' && (
                <button
                  className="btn btn-danger btn-sm"
                  disabled={saving}
                  onClick={handleClearKey}
                >
                  <Trash2 size={12} />
                  Clear
                </button>
              )}
            </div>

            <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
              <input
                className="input"
                type="password"
                style={{ flex: 1 }}
                placeholder="sk-or-v1-..."
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSaveKey();
                }}
              />
              <button
                className="btn btn-primary"
                disabled={saving || !apiKeyInput.trim()}
                onClick={handleSaveKey}
              >
                Save Key
              </button>
              <button className="btn" disabled={testing} onClick={handleTest}>
                <RefreshCw size={13} />
                {testing ? 'Testing...' : 'Test'}
              </button>
            </div>

            {testResult && (
              <div
                style={{
                  fontSize: 12,
                  padding: '6px 10px',
                  borderRadius: 6,
                  background: testResult.ok ? 'var(--kept-soft)' : 'var(--cut-soft)',
                  color: testResult.ok ? 'var(--kept)' : 'var(--cut)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                {testResult.ok && <CheckCircle2 size={13} />}
                {testResult.message}
              </div>
            )}
          </div>

          <div className="form-field">
            <label className="form-label">Default Filler Words (comma-separated)</label>
            <input
              className="input"
              value={fillerText}
              onChange={(e) => setFillerText(e.target.value)}
              placeholder="um, uh, er, ah, hmm, like"
            />
          </div>

          <div className="form-field">
            <label className="form-label">On Startup</label>
            <select
              className="select"
              value={startupBehavior}
              onChange={(e) => setStartupBehavior(e.target.value as StartupBehavior)}
            >
              <option value="restore-prompt">
                Show "Restore Previous Project" when opening (Default)
              </option>
              <option value="clean-canvas">Always start with a clean canvas</option>
            </select>
            <div style={{ fontSize: 11.5, color: 'var(--text-muted)', lineHeight: 1.4 }}>
              {startupBehavior === 'restore-prompt'
                ? 'Shows a prompt on the start screen to restore your last working session when the program opens.'
                : 'Skips the restore prompt and opens directly to a clean empty canvas.'}
            </div>
          </div>

          <div className="form-field">
            <label className="form-label">Appearance</label>
            <select
              className="select"
              value={theme}
              onChange={(e) => setTheme(e.target.value as 'dark' | 'light')}
            >
              <option value="dark">Dark Studio (Default)</option>
              <option value="light">Light Theme</option>
            </select>
          </div>

          <div className="form-field">
            <span className="form-label">System Media Engines</span>
            <div
              style={{
                padding: '8px 10px',
                borderRadius: 8,
                background: 'var(--bg-panel-alt)',
                border: '1px solid var(--border)',
                fontSize: 11.5,
                fontFamily: 'Cascadia Mono, Consolas, monospace',
                color: 'var(--text-secondary)',
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
              }}
            >
              <div>FFmpeg: {settings.ffmpegPath ?? 'NOT FOUND (install ffmpeg on PATH)'}</div>
              <div>FFprobe: {settings.ffprobePath ?? 'NOT FOUND'}</div>
              <div>VAD Engine: Silero VAD v5 ONNX (local CPU)</div>
              <div>
                Storage Mode: {settings.isPortable ? 'Portable (self-contained)' : 'Standard'}
                {settings.dataDir ? ` — ${settings.dataDir}` : ''}
              </div>
            </div>
          </div>
        </div>

        <div className="modal-footer">
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" onClick={handleSavePrefs}>
            Save Preferences
          </button>
        </div>
      </div>
    </div>
  );
};
