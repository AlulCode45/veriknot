import { useCallback, useEffect, useState } from 'react';
import { Bell, PauseCircle, Plus, Trash2 } from 'lucide-react';
import { api } from '../../api';
import type { StoredAlertChannel, StoredAlertRule, StoredMaintenanceWindow } from '../../types';
import { CustomSelect } from '../ui/CustomSelect';

interface AlertsSectionProps {
  flowId: string | null;
  onToast: (tone: 'success' | 'error' | 'info', message: string) => void;
}

export function AlertsSection({ flowId, onToast }: AlertsSectionProps) {
  const [channels, setChannels] = useState<StoredAlertChannel[]>([]);
  const [rules, setRules] = useState<StoredAlertRule[]>([]);
  const [windows, setWindows] = useState<StoredMaintenanceWindow[]>([]);
  const [mwName, setMwName] = useState('Scheduled deploy');
  const [mwScope, setMwScope] = useState<'all' | 'current'>('all');
  const [mwMinutes, setMwMinutes] = useState(60);

  const [chName, setChName] = useState('Ops channel');
  const [chType, setChType] = useState<'webhook' | 'discord' | 'telegram' | 'slack' | 'email'>('slack');
  const [urlField, setUrlField] = useState('');
  const [botToken, setBotToken] = useState('');
  const [chatId, setChatId] = useState('');
  const [smtpHost, setSmtpHost] = useState('smtp.example.com');
  const [smtpFrom, setSmtpFrom] = useState('alerts@example.com');
  const [smtpTo, setSmtpTo] = useState('oncall@example.com');

  const [ruleChannelId, setRuleChannelId] = useState('');
  const [threshold, setThreshold] = useState(2);

  const load = useCallback(async () => {
    try {
      const [chs, rls, mws] = await Promise.all([
        api.listAlertChannels(),
        api.listAlertRules(),
        api.listMaintenanceWindows(),
      ]);
      setChannels(chs);
      setRules(rls);
      setWindows(mws);
      if (!ruleChannelId && chs[0]) setRuleChannelId(chs[0].id);
    } catch (err) {
      onToast('error', `Failed to load alerts: ${String(err)}`);
    }
  }, [onToast, ruleChannelId]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSaveChannel = async () => {
    const id = `ch-${Date.now().toString(36)}`;
    let config_json: Record<string, unknown> = {};
    if (chType === 'webhook') config_json = { url: urlField };
    else if (chType === 'discord' || chType === 'slack') config_json = { webhook_url: urlField };
    else if (chType === 'telegram') config_json = { bot_token: botToken, chat_id: chatId };
    else if (chType === 'email') {
      config_json = {
        smtp_host: smtpHost,
        smtp_port: 587,
        from: smtpFrom,
        to: smtpTo,
        use_tls: true,
      };
    }

    try {
      await api.saveAlertChannel({
        id,
        name: chName.trim() || chType,
        channel_type: chType,
        config_json,
        enabled: true,
      });
      setUrlField('');
      onToast('success', 'Alert channel created');
      await load();
    } catch (err) {
      onToast('error', String(err));
    }
  };

  const handleSaveRule = async () => {
    if (!flowId || !ruleChannelId) return;
    try {
      await api.saveAlertRule({
        id: `rule-${flowId}-${ruleChannelId}`,
        flow_id: flowId,
        channel_id: ruleChannelId,
        consecutive_failures_threshold: Math.max(1, threshold),
        enabled: true,
      });
      onToast('success', 'Alert rule bound to flow');
      await load();
    } catch (err) {
      onToast('error', String(err));
    }
  };

  const flowRules = rules.filter((r) => !flowId || r.flow_id === flowId);

  return (
    <div className="space-y-6">
      {/* Alert Channels */}
      <section
        className="space-y-3 border p-4"
        style={{
          background: 'var(--surface-1)',
          borderColor: 'var(--border)',
          borderRadius: 'var(--radius-panel)',
        }}
      >
        <h3 className="text-[13px] font-semibold" style={{ color: 'var(--text)' }}>
          Notification channels
        </h3>

        {channels.length > 0 && (
          <div className="space-y-1.5">
            {channels.map((ch) => (
              <div
                key={ch.id}
                className="flex items-center justify-between border px-3 py-2 text-[12px]"
                style={{
                  background: 'var(--surface-2)',
                  borderColor: 'var(--border)',
                  borderRadius: 'var(--radius-control)',
                }}
              >
                <div className="flex items-center gap-2">
                  <Bell className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                  <span className="font-medium">{ch.name}</span>
                  <span
                    className="px-1.5 py-0.5 font-mono text-[10px]"
                    style={{
                      background: 'var(--surface-1)',
                      color: 'var(--text-muted)',
                      borderRadius: 'var(--radius-chip)',
                    }}
                  >
                    {ch.channel_type}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await api.deleteAlertChannel(ch.id);
                    await load();
                  }}
                  aria-label={`Delete channel ${ch.name}`}
                  style={{ color: 'var(--fail)' }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="grid grid-cols-1 gap-2.5 border-t pt-3 sm:grid-cols-2" style={{ borderColor: 'var(--border)' }}>
          <label className="space-y-1">
            <span className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
              Channel name
            </span>
            <input
              type="text"
              value={chName}
              onChange={(e) => setChName(e.target.value)}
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
          <div className="space-y-1">
            <span className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
              Type
            </span>
            <CustomSelect
              value={chType}
              onChange={(v) => setChType(v as typeof chType)}
              ariaLabel="Channel type"
              options={[
                { value: 'slack', label: 'Slack webhook' },
                { value: 'discord', label: 'Discord webhook' },
                { value: 'telegram', label: 'Telegram bot' },
                { value: 'webhook', label: 'Generic HTTP webhook' },
                { value: 'email', label: 'Email (SMTP)' },
              ]}
            />
          </div>
        </div>

        {(chType === 'webhook' || chType === 'discord' || chType === 'slack') && (
          <input
            type="url"
            value={urlField}
            onChange={(e) => setUrlField(e.target.value)}
            placeholder="https://hooks.slack.com/services/..."
            aria-label="Webhook URL"
            className="w-full border px-2.5 font-mono text-[12px]"
            style={{
              height: 'var(--control-h)',
              background: 'var(--surface-2)',
              borderColor: 'var(--border)',
              color: 'var(--text)',
              borderRadius: 'var(--radius-control)',
            }}
          />
        )}

        {chType === 'telegram' && (
          <div className="grid grid-cols-2 gap-2">
            <input
              type="password"
              value={botToken}
              onChange={(e) => setBotToken(e.target.value)}
              placeholder="Bot token"
              className="border px-2.5 font-mono text-[12px]"
              style={{
                height: 'var(--control-h)',
                background: 'var(--surface-2)',
                borderColor: 'var(--border)',
                color: 'var(--text)',
                borderRadius: 'var(--radius-control)',
              }}
            />
            <input
              type="text"
              value={chatId}
              onChange={(e) => setChatId(e.target.value)}
              placeholder="Chat ID (-100...)"
              className="border px-2.5 font-mono text-[12px]"
              style={{
                height: 'var(--control-h)',
                background: 'var(--surface-2)',
                borderColor: 'var(--border)',
                color: 'var(--text)',
                borderRadius: 'var(--radius-control)',
              }}
            />
          </div>
        )}

        {chType === 'email' && (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <input
              type="text"
              value={smtpHost}
              onChange={(e) => setSmtpHost(e.target.value)}
              placeholder="smtp.example.com"
              className="border px-2.5 font-mono text-[12px]"
              style={{
                height: 'var(--control-h)',
                background: 'var(--surface-2)',
                borderColor: 'var(--border)',
                color: 'var(--text)',
                borderRadius: 'var(--radius-control)',
              }}
            />
            <input
              type="email"
              value={smtpFrom}
              onChange={(e) => setSmtpFrom(e.target.value)}
              placeholder="from@example.com"
              className="border px-2.5 font-mono text-[12px]"
              style={{
                height: 'var(--control-h)',
                background: 'var(--surface-2)',
                borderColor: 'var(--border)',
                color: 'var(--text)',
                borderRadius: 'var(--radius-control)',
              }}
            />
            <input
              type="email"
              value={smtpTo}
              onChange={(e) => setSmtpTo(e.target.value)}
              placeholder="oncall@example.com"
              className="border px-2.5 font-mono text-[12px]"
              style={{
                height: 'var(--control-h)',
                background: 'var(--surface-2)',
                borderColor: 'var(--border)',
                color: 'var(--text)',
                borderRadius: 'var(--radius-control)',
              }}
            />
          </div>
        )}

        <button
          type="button"
          onClick={() => void handleSaveChannel()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold"
          style={{
            background: 'var(--accent)',
            color: 'var(--accent-fg)',
            borderRadius: 'var(--radius-control)',
          }}
        >
          <Plus className="h-3.5 w-3.5" /> Add channel
        </button>
      </section>

      {/* Alert Rules for Current Flow */}
      <section
        className="space-y-3 border p-4"
        style={{
          background: 'var(--surface-1)',
          borderColor: 'var(--border)',
          borderRadius: 'var(--radius-panel)',
        }}
      >
        <h3 className="text-[13px] font-semibold" style={{ color: 'var(--text)' }}>
          Alert rules {flowId ? `for ${flowId}` : ''}
        </h3>

        {flowRules.map((r) => (
          <div
            key={r.id}
            className="flex items-center justify-between border px-3 py-2 text-[12px]"
            style={{
              background: 'var(--surface-2)',
              borderColor: 'var(--border)',
              borderRadius: 'var(--radius-control)',
            }}
          >
            <div className="flex items-center gap-2">
              <span className="font-mono">{r.channel_id}</span>
              <span style={{ color: 'var(--text-muted)' }}>
                threshold: {r.consecutive_failures_threshold}
              </span>
              <span
                className="px-1.5 py-0.5 font-mono text-[10px]"
                style={{
                  background: r.last_state === 'PASS' ? 'var(--pass-soft)' : 'var(--fail-soft)',
                  color: r.last_state === 'PASS' ? 'var(--pass-strong)' : 'var(--fail-strong)',
                  borderRadius: 'var(--radius-chip)',
                }}
              >
                {r.last_state}
              </span>
            </div>
            <button
              type="button"
              onClick={async () => {
                await api.deleteAlertRule(r.id);
                await load();
              }}
              aria-label={`Delete alert rule ${r.id}`}
              style={{ color: 'var(--fail)' }}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}

        {flowId && channels.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <div className="w-48">
              <CustomSelect
                compact
                value={ruleChannelId}
                onChange={setRuleChannelId}
                ariaLabel="Alert channel"
                options={channels.map((c) => ({ value: c.id, label: c.name }))}
              />
            </div>
            <input
              type="number"
              min={1}
              max={20}
              value={threshold}
              onChange={(e) => setThreshold(Number(e.target.value) || 1)}
              aria-label="Consecutive failure threshold"
              className="w-20 border px-2 font-mono text-[12px] tabular-nums"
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
              onClick={() => void handleSaveRule()}
              className="inline-flex h-8 items-center gap-1 border px-2.5 text-[12px] font-medium"
              style={{
                background: 'var(--surface-2)',
                borderColor: 'var(--border)',
                color: 'var(--text)',
                borderRadius: 'var(--radius-control)',
              }}
            >
              <Plus className="h-3.5 w-3.5" /> Bind rule
            </button>
          </div>
        )}
      </section>

      {/* Maintenance Windows (Alert Silence) */}
      <section
        className="space-y-3 border p-4"
        style={{
          background: 'var(--surface-1)',
          borderColor: 'var(--border)',
          borderRadius: 'var(--radius-panel)',
        }}
      >
        <div className="flex items-center gap-2">
          <PauseCircle className="h-4 w-4" style={{ color: 'var(--pending)' }} />
          <h3 className="text-[14px] font-semibold" style={{ color: 'var(--text)' }}>
            Maintenance windows (Silence alerts)
          </h3>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={mwName}
            onChange={(e) => setMwName(e.target.value)}
            placeholder="Window label"
            aria-label="Maintenance window label"
            className="min-w-[160px] flex-1 border px-2.5 text-[12px]"
            style={{
              height: 'var(--control-h-sm)',
              background: 'var(--surface-2)',
              borderColor: 'var(--border)',
              color: 'var(--text)',
              borderRadius: 'var(--radius-control)',
            }}
          />
          <div className="w-36">
            <CustomSelect
              compact
              value={mwScope}
              onChange={(val) => setMwScope(val as 'all' | 'current')}
              ariaLabel="Maintenance scope"
              options={[
                { value: 'all', label: 'All flows' },
                ...(flowId ? [{ value: 'current', label: 'Current flow' }] : []),
              ]}
            />
          </div>
          <div className="w-28">
            <CustomSelect
              compact
              value={String(mwMinutes)}
              onChange={(val) => setMwMinutes(Number(val) || 60)}
              ariaLabel="Silence duration"
              options={[
                { value: '30', label: '30 min' },
                { value: '60', label: '1 hour' },
                { value: '120', label: '2 hours' },
                { value: '480', label: '8 hours' },
              ]}
            />
          </div>
          <button
            type="button"
            onClick={async () => {
              const now = Date.now();
              const startsAt = new Date(now).toISOString();
              const endsAt = new Date(now + mwMinutes * 60_000).toISOString();
              try {
                await api.saveMaintenanceWindow({
                  id: `mw-${Date.now().toString(36)}`,
                  name: mwName.trim() || 'Maintenance window',
                  flow_id: mwScope === 'current' && flowId ? flowId : null,
                  starts_at: startsAt,
                  ends_at: endsAt,
                  enabled: true,
                });
                onToast('success', 'Maintenance window activated');
                await load();
              } catch (err) {
                onToast('error', String(err));
              }
            }}
            className="inline-flex h-8 items-center gap-1 px-3 text-[12px] font-semibold"
            style={{
              background: 'var(--accent)',
              color: 'var(--accent-fg)',
              borderRadius: 'var(--radius-control)',
            }}
          >
            <Plus className="h-3.5 w-3.5" /> Start silence
          </button>
        </div>

        {windows.length === 0 ? (
          <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
            No maintenance windows scheduled.
          </p>
        ) : (
          <div className="space-y-1.5">
            {windows.map((w) => {
              const nowMs = Date.now();
              const active =
                w.enabled &&
                new Date(w.starts_at).getTime() <= nowMs &&
                new Date(w.ends_at).getTime() >= nowMs;
              return (
                <div
                  key={w.id}
                  className="flex items-center justify-between gap-2 border px-3 py-2 text-[12px]"
                  style={{
                    background: 'var(--surface-2)',
                    borderColor: 'var(--border)',
                    borderRadius: 'var(--radius-control)',
                  }}
                >
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="font-semibold" style={{ color: 'var(--text)' }}>
                      {w.name}
                    </span>
                    <span
                      className="px-1.5 py-0.5 font-mono text-[10px]"
                      style={{
                        background: 'var(--surface-1)',
                        color: 'var(--text-muted)',
                        borderRadius: 'var(--radius-chip)',
                      }}
                    >
                      {w.flow_id ?? 'All flows'}
                    </span>
                    <span
                      className="px-1.5 py-0.5 text-[10px] font-medium"
                      style={{
                        background: active ? 'var(--pending-soft)' : 'var(--surface-1)',
                        color: active ? 'var(--pending-strong)' : 'var(--text-faint)',
                        borderRadius: 'var(--radius-chip)',
                      }}
                    >
                      {active ? 'Active' : 'Ended'}
                    </span>
                    <span className="font-mono text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                      until {new Date(w.ends_at).toLocaleTimeString()}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await api.deleteMaintenanceWindow(w.id);
                      await load();
                    }}
                    aria-label={`Delete maintenance window ${w.name}`}
                    style={{ color: 'var(--fail)' }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
