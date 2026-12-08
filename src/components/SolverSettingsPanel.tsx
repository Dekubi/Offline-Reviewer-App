import React, { useState } from 'react';
import { loadSolverSettings, saveSolverSettings, type SolverSettings } from '../lib/solver';
import { isTauri, openExternal } from '../lib/openExternal';

/** Settings for the optional Auto-solve button (Ollama on this PC or the user's own Gemini API key). */
export const SolverSettingsPanel: React.FC = () => {
  const [s, setS] = useState<SolverSettings>(loadSolverSettings);
  const update = (patch: Partial<SolverSettings>) => {
    const next = { ...s, ...patch };
    setS(next);
    saveSolverSettings(next);
  };

  return (
    <div className="card-panel" style={{ marginTop: 22 }}>
      <h3 style={{ margin: '0 0 6px', fontSize: 16 }}>AI Solver (optional)</h3>
      <p style={{ margin: '0 0 14px', fontSize: 13, color: 'var(--text-muted)' }}>
        Adds Auto-solve and Solve all buttons. Without it you can still use <b>Ask Gemini</b> on any card,
        which copies the question and opens Gemini on the web, no login needed.
      </p>
      <div className="row" style={{ alignItems: 'flex-end' }}>
        <label>
          <span className="field-label">Solver</span>
          <select className="input" value={s.provider} onChange={(e) => update({ provider: e.target.value as SolverSettings['provider'] })}>
            <option value="none">Off</option>
            {isTauri() && <option value="ollama">Ollama on this PC (free, offline)</option>}
            <option value="gemini">Gemini API (your own free key)</option>
          </select>
        </label>
        {s.provider === 'ollama' && (
          <label>
            <span className="field-label">Ollama model</span>
            <input className="input" value={s.ollamaModel} onChange={(e) => update({ ollamaModel: e.target.value })} />
          </label>
        )}
        {s.provider === 'gemini' && (
          <>
            <label>
              <span className="field-label">Gemini API key</span>
              <input className="input" type="password" value={s.geminiKey} onChange={(e) => update({ geminiKey: e.target.value.trim() })} />
            </label>
            <label>
              <span className="field-label">Model</span>
              <input className="input" value={s.geminiModel} onChange={(e) => update({ geminiModel: e.target.value.trim() })} />
            </label>
          </>
        )}
      </div>
      {s.provider === 'gemini' && (
        <p style={{ margin: '12px 0 0', fontSize: 12, color: 'var(--text-muted)' }}>
          Free key from Google AI Studio (sign in with any Google account, then &quot;Create API key&quot;). It uses your own
          free quota. Questions you solve are sent to Google; the key is stored only on this device.{' '}
          <button className="btn btn-sm" onClick={() => void openExternal('https://aistudio.google.com/apikey')}>
            Get a free key
          </button>
        </p>
      )}
    </div>
  );
};
