import { useCallback, useEffect, useState } from 'react';
import { KeyRound, Plus, Save, Shield, Trash2 } from 'lucide-react';
import { api } from '../../api';
import type { StoredEnvironment } from '../../types';

interface EnvironmentsSectionProps {
  onToast: (tone: 'success' | 'error' | 'info', message: string) => void;
}

export function EnvironmentsSection({ onToast }: EnvironmentsSectionProps) {
  const [envs, setEnvs] = useState<StoredEnvironment[]>([]);
  const [loading, setLoading] = useState(true);

  const [name, setName] = useState('production');
  const [isDefault, setIsDefault] = useState(true);
  const [vars, setVars] = useState<[string, string][]>([['BASE_URL', 'https://api.example.com']]);
  const [existingSecretKeys, setExistingSecretKeys] = useState<string[]>([]);
  const [secretsPatch, setSecretsPatch] = useState<Record<string, string | null>>({});
  const [newSecretKey, setNewSecretKey] = useState('');
  const [newSecretVal, setNewSecretVal] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const list = await api.listEnvironments();
      setEnvs(list);
      if (list[0]) {
        selectEnv(list[0]);
      }
    } catch (err) {
      onToast('error', `Failed to load environments: ${String(err)}`);
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const selectEnv = (env: StoredEnvironment) => {
    setName(env.name);
    setIsDefault(env.is_default);
    setVars(Object.entries(env.variables));
    setExistingSecretKeys(env.secret_keys);
    setSecretsPatch({});
  };

  const handleSave = async () => {
    if (!name.trim()) return;
    const variables: Record<string, string> = {};
    for (const [k, v] of vars) {
      if (k.trim()) variables[k.trim()] = v;
    }
    try {
      const saved = await api.saveEnvironment({
        name: name.trim(),
        variables,
        secrets_patch: secretsPatch,
        is_default: isDefault,
      });
      setSecretsPatch({});
      setExistingSecretKeys(saved.secret_keys);
      onToast('success', `Saved environment "${saved.name}"`);
      const list = await api.listEnvironments();
      setEnvs(list);
    } catch (err) {
      onToast('error', `Save failed: ${String(err)}`);
    }
  };

  const handleAddSecret = () => {
    const k = newSecretKey.trim();
    if (!k || !newSecretVal) return;
    setSecretsPatch((prev) => ({ ...prev, [k]: newSecretVal }));
    if (!existingSecretKeys.includes(k)) {
      setExistingSecretKeys((prev) => [...prev, k].sort());
    }
    setNewSecretKey('');
    setNewSecretVal('');
  };

  const handleRemoveSecret = (key: string) => {
    setSecretsPatch((prev) => ({ ...prev, [key]: null }));
    setExistingSecretKeys((prev) => prev.filter((k) => k !== key));
  };

  return (
    <div className="space-y-5">
      {/* Existing Environments Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {loading ? (
            <span className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
              Loading environments...
            </span>
          ) : (
            envs.map((env) => (
              <button
                key={env.name}
                type="button"
                onClick={() => selectEnv(env)}
                className="inline-flex items-center gap-1.5 border px-2.5 py-1 text-[12px] font-medium"
                style={{
                  background: name === env.name ? 'var(--accent-soft)' : 'var(--surface-1)',
                  borderColor: name === env.name ? 'var(--accent)' : 'var(--border)',
                  color: name === env.name ? 'var(--accent)' : 'var(--text)',
                  borderRadius: 'var(--radius-control)',
                }}
              >
                <span className="font-mono">{env.name}</span>
                {env.is_default && (
                  <span
                    className="px-1 py-0.5 text-[10px]"
                    style={{
                      background: 'var(--pass-soft)',
                      color: 'var(--pass-strong)',
                      borderRadius: 'var(--radius-chip)',
                    }}
                  >
                    Default
                  </span>
                )}
              </button>
            ))
          )}
        </div>

        <button
          type="button"
          onClick={() => {
            setName(`env_${envs.length + 1}`);
            setIsDefault(envs.length === 0);
            setVars([]);
            setExistingSecretKeys([]);
            setSecretsPatch({});
          }}
          className="inline-flex items-center gap-1 border px-2.5 py-1 text-[12px] font-medium"
          style={{
            background: 'var(--surface-1)',
            borderColor: 'var(--border)',
            color: 'var(--text)',
            borderRadius: 'var(--radius-control)',
          }}
        >
          <Plus className="h-3.5 w-3.5" /> New environment
        </button>
      </div>

      {/* Environment Editor Card */}
      <section
        className="space-y-4 border p-4"
        style={{
          background: 'var(--surface-1)',
          borderColor: 'var(--border)',
          borderRadius: 'var(--radius-panel)',
        }}
      >
        <div className="flex flex-wrap items-end justify-between gap-3">
          <label className="space-y-1">
            <span className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
              Environment name
            </span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="block w-56 border px-2.5 font-mono text-[12px]"
              style={{
                height: 'var(--control-h)',
                background: 'var(--surface-2)',
                borderColor: 'var(--border)',
                color: 'var(--text)',
                borderRadius: 'var(--radius-control)',
              }}
            />
          </label>

          <div className="flex items-center gap-3">
            <label className="inline-flex items-center gap-2 text-[12px]">
              <input
                type="checkbox"
                checked={isDefault}
                onChange={(e) => setIsDefault(e.target.checked)}
              />
              <span style={{ color: 'var(--text)' }}>Default for scheduled runs</span>
            </label>

            <button
              type="button"
              onClick={() => void handleSave()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold"
              style={{
                background: 'var(--accent)',
                color: 'var(--accent-fg)',
                borderRadius: 'var(--radius-control)',
              }}
            >
              <Save className="h-3.5 w-3.5" /> Save environment
            </button>
          </div>
        </div>

        {/* Plain Variables */}
        <div className="space-y-2 border-t pt-3" style={{ borderColor: 'var(--border)' }}>
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
              Variables ({'{{env.KEY}}'})
            </span>
            <button
              type="button"
              onClick={() => setVars((prev) => [...prev, ['', '']])}
              className="inline-flex items-center gap-1 px-2 py-1 text-[12px]"
              style={{
                background: 'var(--surface-2)',
                color: 'var(--text)',
                borderRadius: 'var(--radius-chip)',
              }}
            >
              <Plus className="h-3.5 w-3.5" /> Add variable
            </button>
          </div>
          {vars.map(([k, v], idx) => (
            <div key={idx} className="flex items-center gap-1.5">
              <input
                type="text"
                value={k}
                onChange={(e) =>
                  setVars((prev) => prev.map((row, i) => (i === idx ? [e.target.value, row[1]] : row)))
                }
                placeholder="KEY"
                className="w-2/5 border px-2 font-mono text-[12px]"
                style={{
                  height: 'var(--control-h-sm)',
                  background: 'var(--surface-2)',
                  borderColor: 'var(--border)',
                  color: 'var(--text)',
                  borderRadius: 'var(--radius-control)',
                }}
              />
              <input
                type="text"
                value={v}
                onChange={(e) =>
                  setVars((prev) => prev.map((row, i) => (i === idx ? [row[0], e.target.value] : row)))
                }
                placeholder="value"
                className="flex-1 border px-2 font-mono text-[12px]"
                style={{
                  height: 'var(--control-h-sm)',
                  background: 'var(--surface-2)',
                  borderColor: 'var(--border)',
                  color: 'var(--text)',
                  borderRadius: 'var(--radius-control)',
                }}
              />
              <button
                type="button"
                onClick={() => setVars((prev) => prev.filter((_, i) => i !== idx))}
                aria-label="Remove variable"
                className="inline-flex h-8 w-8 items-center justify-center"
                style={{ color: 'var(--text-muted)' }}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>

        {/* Encrypted Secrets */}
        <div className="space-y-2.5 border-t pt-3" style={{ borderColor: 'var(--border)' }}>
          <div className="flex items-center gap-1.5 text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
            <Shield className="h-3.5 w-3.5" style={{ color: 'var(--pass)' }} />
            <span>Encrypted secrets (AES-256-GCM &bull; {'{{secret.KEY}}'})</span>
          </div>

          {existingSecretKeys.length > 0 && (
            <div className="space-y-1.5">
              {existingSecretKeys.map((key) => (
                <div
                  key={key}
                  className="flex items-center justify-between border px-2.5 py-1.5 font-mono text-[12px]"
                  style={{
                    background: 'var(--surface-2)',
                    borderColor: 'var(--border)',
                    borderRadius: 'var(--radius-control)',
                  }}
                >
                  <div className="flex items-center gap-2">
                    <KeyRound className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
                    <span>{key}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span style={{ color: 'var(--text-faint)' }}>
                      {key in secretsPatch ? 'Pending save' : '••••••••'}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleRemoveSecret(key)}
                      aria-label={`Delete secret ${key}`}
                      style={{ color: 'var(--fail)' }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={newSecretKey}
              onChange={(e) => setNewSecretKey(e.target.value)}
              placeholder="SECRET_KEY"
              aria-label="New secret key"
              className="w-2/5 border px-2 font-mono text-[12px]"
              style={{
                height: 'var(--control-h-sm)',
                background: 'var(--surface-2)',
                borderColor: 'var(--border)',
                color: 'var(--text)',
                borderRadius: 'var(--radius-control)',
              }}
            />
            <input
              type="password"
              value={newSecretVal}
              onChange={(e) => setNewSecretVal(e.target.value)}
              placeholder="Secret value (write-only)"
              aria-label="New secret value"
              className="flex-1 border px-2 font-mono text-[12px]"
              style={{
                height: 'var(--control-h-sm)',
                background: 'var(--surface-2)',
                borderColor: 'var(--border)',
                color: 'var(--text)',
                borderRadius: 'var(--radius-control)',
              }}
            />
            <button
              type="button"
              onClick={handleAddSecret}
              className="inline-flex h-8 items-center gap-1 border px-2.5 text-[12px] font-medium"
              style={{
                background: 'var(--surface-2)',
                borderColor: 'var(--border)',
                color: 'var(--text)',
                borderRadius: 'var(--radius-control)',
              }}
            >
              <Plus className="h-3.5 w-3.5" /> Stage
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
