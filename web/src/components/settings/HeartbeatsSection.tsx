import { useCallback, useEffect, useState } from 'react';
import { Copy, HeartPulse, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { api } from '../../api';
import type { StoredAlertChannel, StoredHeartbeat } from '../../types';

interface HeartbeatsSectionProps {
  onToast: (tone: 'success' | 'error' | 'info', message: string) => void;
}

export function HeartbeatsSection({ onToast }: HeartbeatsSectionProps) {
  const [items, setItems] = useState<StoredHeartbeat[]>([]);
  const [channels, setChannels] = useState<StoredAlertChannel[]>([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState('');
  const [intervalSecs, setIntervalSecs] = useState(300);
  const [graceSecs, setGraceSecs] = useState(60);
  const [selectedChannels, setSelectedChannels] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [hbs, chs] = await Promise.all([api.listHeartbeats(), api.listAlertChannels()]);
      setItems(hbs);
      setChannels(chs);
    } catch (err) {
      onToast('error', String(err));
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      onToast('error', 'Heartbeat name is required');
      return;
    }
    setCreating(true);
    try {
      await api.createHeartbeat({
        name: name.trim(),
        expected_interval_secs: Math.max(10, intervalSecs),
        grace_period_secs: Math.max(0, graceSecs),
        notify_channels: selectedChannels,
      });
      setName('');
      onToast('success', 'Heartbeat monitor created');
      await load();
    } catch (err) {
      onToast('error', String(err));
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await api.deleteHeartbeat(id);
      setItems((prev) => prev.filter((item) => item.id !== id));
      onToast('success', 'Heartbeat deleted');
    } catch (err) {
      onToast('error', String(err));
    }
  };

  const copyPingUrl = async (token: string) => {
    const url = `${window.location.origin}/hb/${token}`;
    try {
      await navigator.clipboard.writeText(url);
      onToast('info', 'Copied ping URL to clipboard');
    } catch {
      onToast('info', url);
    }
  };

  const toggleChannel = (id: string) => {
    setSelectedChannels((prev) =>
      prev.includes(id) ? prev.filter((c) => c !== id) : [...prev, id]
    );
  };

  return (
    <div className="space-y-4">
      <section className="vk-settings-card space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <HeartPulse className="h-4 w-4" style={{ color: 'var(--accent)' }} />
            <h3 className="text-[13px] font-semibold" style={{ color: 'var(--text)' }}>
              New passive heartbeat (Dead Man&apos;s Switch)
            </h3>
          </div>
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1 border px-2 py-1 text-[11px]"
            style={{
              background: 'var(--surface-2)',
              borderColor: 'var(--border)',
              color: 'var(--text-muted)',
              borderRadius: 'var(--radius-control)',
            }}
          >
            <RefreshCw className="h-3 w-3" /> Refresh
          </button>
        </div>

        <form onSubmit={(e) => void handleCreate(e)} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="space-y-1">
              <span className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
                Name
              </span>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Nightly DB Backup"
                className="w-full border px-2.5 text-[12px]"
                style={{
                  height: 'var(--control-h)',
                  background: 'var(--surface-2)',
                  borderColor: 'var(--border)',
                  color: 'var(--text)',
                  borderRadius: 'var(--radius-control)',
                }}
              />
            </label>
            <label className="space-y-1">
              <span className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
                Expected interval (secs)
              </span>
              <input
                type="number"
                min={10}
                value={intervalSecs}
                onChange={(e) => setIntervalSecs(Number(e.target.value) || 60)}
                className="w-full border px-2.5 font-mono text-[12px] tabular-nums"
                style={{
                  height: 'var(--control-h)',
                  background: 'var(--surface-2)',
                  borderColor: 'var(--border)',
                  color: 'var(--text)',
                  borderRadius: 'var(--radius-control)',
                }}
              />
            </label>
            <label className="space-y-1">
              <span className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
                Grace period (secs)
              </span>
              <input
                type="number"
                min={0}
                value={graceSecs}
                onChange={(e) => setGraceSecs(Math.max(0, Number(e.target.value) || 0))}
                className="w-full border px-2.5 font-mono text-[12px] tabular-nums"
                style={{
                  height: 'var(--control-h)',
                  background: 'var(--surface-2)',
                  borderColor: 'var(--border)',
                  color: 'var(--text)',
                  borderRadius: 'var(--radius-control)',
                }}
              />
            </label>
          </div>

          {channels.length > 0 && (
            <div className="space-y-1.5">
              <span className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
                Alert channels on missed ping
              </span>
              <div className="flex flex-wrap gap-2">
                {channels.map((ch) => {
                  const active = selectedChannels.includes(ch.id);
                  return (
                    <button
                      key={ch.id}
                      type="button"
                      onClick={() => toggleChannel(ch.id)}
                      className="border px-2.5 py-1 text-[11px] font-medium"
                      style={{
                        background: active ? 'var(--accent-soft)' : 'var(--surface-2)',
                        borderColor: active ? 'var(--accent)' : 'var(--border)',
                        color: active ? 'var(--accent)' : 'var(--text-muted)',
                        borderRadius: 'var(--radius-chip)',
                      }}
                    >
                      {ch.name} ({ch.channel_type})
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={creating}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-medium"
            style={{
              background: 'var(--accent)',
              color: 'var(--accent-contrast, #fff)',
              borderRadius: 'var(--radius-control)',
            }}
          >
            <Plus className="h-3.5 w-3.5" />
            {creating ? 'Creating...' : 'Create heartbeat'}
          </button>
        </form>
      </section>

      <section className="vk-settings-card space-y-3">
        <h3 className="text-[13px] font-semibold" style={{ color: 'var(--text)' }}>
          Active heartbeats ({items.length})
        </h3>
        {loading ? (
          <div className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
            Loading heartbeats...
          </div>
        ) : items.length === 0 ? (
          <div className="text-[12px]" style={{ color: 'var(--text-faint)' }}>
            No heartbeats configured yet. Create one to monitor cron jobs or backup scripts via{' '}
            <code className="font-mono">GET/POST /hb/&lt;token&gt;</code>.
          </div>
        ) : (
          <div className="space-y-2">
            {items.map((hb) => {
              const statusColor =
                hb.status === 'UP'
                  ? 'var(--pass)'
                  : hb.status === 'DOWN'
                    ? 'var(--fail)'
                    : 'var(--warn, #d97706)';
              const statusBg =
                hb.status === 'UP'
                  ? 'var(--pass-soft)'
                  : hb.status === 'DOWN'
                    ? 'var(--fail-soft)'
                    : 'var(--warn-soft, rgba(245, 158, 11, 0.14))';
              return (
                <div
                  key={hb.id}
                  className="flex flex-wrap items-center justify-between gap-3 border p-3"
                  style={{
                    background: 'var(--surface-2)',
                    borderColor: 'var(--border)',
                    borderRadius: 'var(--radius-control)',
                  }}
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2">
                      <span
                        className="px-2 py-0.5 font-mono text-[10px] font-semibold"
                        style={{
                          background: statusBg,
                          color: statusColor,
                          borderRadius: 'var(--radius-chip)',
                        }}
                      >
                        {hb.status}
                      </span>
                      <span className="text-[13px] font-semibold" style={{ color: 'var(--text)' }}>
                        {hb.name}
                      </span>
                    </div>
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      Interval: {hb.expected_interval_secs}s · Grace: {hb.grace_period_secs}s · Last
                      ping:{' '}
                      {hb.last_ping_at
                        ? new Date(hb.last_ping_at).toLocaleString()
                        : 'Never'}
                    </div>
                    <div className="font-mono text-[11px]" style={{ color: 'var(--text-faint)' }}>
                      /hb/{hb.token}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void copyPingUrl(hb.token)}
                      className="inline-flex items-center gap-1 border px-2.5 py-1 text-[11px]"
                      style={{
                        background: 'var(--surface-1)',
                        borderColor: 'var(--border)',
                        color: 'var(--text)',
                        borderRadius: 'var(--radius-control)',
                      }}
                    >
                      <Copy className="h-3 w-3" /> Copy URL
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(hb.id)}
                      aria-label={`Delete heartbeat ${hb.name}`}
                      className="inline-flex h-7 w-7 items-center justify-center"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
