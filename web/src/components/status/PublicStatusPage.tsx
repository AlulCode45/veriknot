import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  CircleHelp,
  Moon,
  RefreshCw,
  Sun,
  XCircle,
} from 'lucide-react';
import { api } from '../../api';
import { formatDuration, formatRelativeTime, humanizeCron } from '../../lib/cronHuman';
import type { PublicStatusSummary } from '../../types';

function getInitialTheme(): 'light' | 'dark' {
  const saved = localStorage.getItem('veriknot-theme');
  if (saved === 'light' || saved === 'dark') return saved;
  if (window.matchMedia?.('(prefers-color-scheme: dark)').matches) return 'dark';
  return 'light';
}

export function PublicStatusPage() {
  const [theme, setTheme] = useState<'light' | 'dark'>(getInitialTheme);
  const [windowHours, setWindowHours] = useState<24 | 168 | 720>(24);
  const [summary, setSummary] = useState<PublicStatusSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('veriknot-theme', theme);
  }, [theme]);

  const loadStatus = useCallback(async () => {
    setError(null);
    try {
      const data = await api.getPublicStatus(windowHours);
      setSummary(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [windowHours]);

  useEffect(() => {
    setLoading(true);
    void loadStatus();
    const timer = window.setInterval(() => {
      void loadStatus();
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [loadStatus]);

  const overallMeta = (() => {
    const s = summary?.overall_status ?? 'unknown';
    if (s === 'operational') {
      return {
        label: 'All systems operational',
        bg: 'var(--pass-soft)',
        border: 'var(--pass)',
        fg: 'var(--pass-strong)',
        Icon: CheckCircle2,
      };
    }
    if (s === 'degraded') {
      return {
        label: 'Partial degradation detected',
        bg: 'var(--pending-soft)',
        border: 'var(--pending)',
        fg: 'var(--pending-strong)',
        Icon: AlertTriangle,
      };
    }
    if (s === 'outage') {
      return {
        label: 'Active incident detected',
        bg: 'var(--fail-soft)',
        border: 'var(--fail)',
        fg: 'var(--fail-strong)',
        Icon: XCircle,
      };
    }
    return {
      label: 'No checks recorded yet',
      bg: 'var(--surface-2)',
      border: 'var(--border)',
      fg: 'var(--text-muted)',
      Icon: CircleHelp,
    };
  })();

  const OverallIcon = overallMeta.Icon;

  return (
    <div
      className="min-h-screen"
      style={{ background: 'var(--bg-canvas)', color: 'var(--text)' }}
    >
      {/* Top Bar */}
      <header
        className="border-b"
        style={{ background: 'var(--surface-1)', borderColor: 'var(--border)' }}
      >
        <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2.5">
            {summary?.branding?.logo_url && /^https?:\/\//i.test(summary.branding.logo_url) ? (
              <img
                src={summary.branding.logo_url}
                alt={summary.branding.title}
                className="h-6 w-6 object-contain"
                style={{ borderRadius: 'var(--radius-chip)' }}
              />
            ) : (
              <svg width="24" height="24" viewBox="0 0 32 32" aria-hidden="true">
                <rect x="0" y="0" width="32" height="32" rx="7" fill="var(--accent)" />
                <path
                  d="M 8.5 16.5 L 23.5 16.5"
                  fill="none"
                  stroke="#FFFFFF"
                  strokeWidth="3.2"
                  strokeLinecap="round"
                />
                <circle cx="8.5" cy="16.5" r="2.6" fill="#FFFFFF" />
                <circle cx="23.5" cy="16.5" r="2.6" fill="#FFFFFF" />
              </svg>
            )}
            <div>
              <div className="text-[14px] font-semibold">
                {summary?.branding?.title || 'VeriKnot Status'}
              </div>
              {summary?.branding?.description && (
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {summary.branding.description}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div
              className="inline-flex p-0.5 text-[11px]"
              style={{ background: 'var(--surface-2)', borderRadius: 'var(--radius-control)' }}
            >
              {(
                [
                  { hours: 24, label: '24h' },
                  { hours: 168, label: '7d' },
                  { hours: 720, label: '30d' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.hours}
                  type="button"
                  onClick={() => setWindowHours(opt.hours)}
                  className="px-2 py-1 font-medium"
                  style={{
                    background: windowHours === opt.hours ? 'var(--surface-1)' : 'transparent',
                    color: windowHours === opt.hours ? 'var(--text)' : 'var(--text-muted)',
                    borderRadius: 'var(--radius-chip)',
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => void loadStatus()}
              aria-label="Refresh status"
              title="Refresh"
              className="inline-flex h-8 w-8 items-center justify-center border"
              style={{
                background: 'var(--surface-1)',
                borderColor: 'var(--border)',
                color: 'var(--text-muted)',
                borderRadius: 'var(--radius-control)',
              }}
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              aria-label="Toggle theme"
              className="inline-flex h-8 w-8 items-center justify-center border"
              style={{
                background: 'var(--surface-1)',
                borderColor: 'var(--border)',
                color: 'var(--text-muted)',
                borderRadius: 'var(--radius-control)',
              }}
            >
              {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            </button>

            <a
              href="/"
              className="inline-flex h-8 items-center gap-1.5 border px-2.5 text-[12px] font-medium"
              style={{
                background: 'var(--surface-1)',
                borderColor: 'var(--border)',
                color: 'var(--text)',
                borderRadius: 'var(--radius-control)',
              }}
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Studio
            </a>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-5 px-4 py-6">
        {/* Overall Banner */}
        <div
          className="flex flex-wrap items-center justify-between gap-3 border px-4 py-3.5"
          style={{
            background: overallMeta.bg,
            borderColor: overallMeta.border,
            color: overallMeta.fg,
            borderRadius: 'var(--radius-panel)',
          }}
        >
          <div className="flex items-center gap-2.5">
            <OverallIcon className="h-5 w-5 shrink-0" />
            <span className="text-[14px] font-semibold">{overallMeta.label}</span>
          </div>
          {summary && (
            <span className="text-[12px] tabular-nums" style={{ opacity: 0.85 }}>
              Updated {formatRelativeTime(summary.generated_at)}
            </span>
          )}
        </div>

        {loading && !summary && (
          <div className="space-y-3">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-24 animate-pulse border"
                style={{
                  background: 'var(--surface-1)',
                  borderColor: 'var(--border)',
                  borderRadius: 'var(--radius-panel)',
                }}
              />
            ))}
          </div>
        )}

        {error && (
          <div
            className="flex items-center justify-between border p-3.5 text-[13px]"
            style={{
              background: 'var(--fail-soft)',
              borderColor: 'var(--fail)',
              color: 'var(--fail-strong)',
              borderRadius: 'var(--radius-panel)',
            }}
          >
            <span>Failed to load status: {error}</span>
            <button
              type="button"
              onClick={() => void loadStatus()}
              className="px-2.5 py-1 text-[12px] font-medium"
              style={{ background: 'var(--surface-1)', borderRadius: 'var(--radius-control)' }}
            >
              Retry
            </button>
          </div>
        )}

        {summary && summary.flows.length === 0 && (
          <div
            className="border p-8 text-center text-[13px]"
            style={{
              background: 'var(--surface-1)',
              borderColor: 'var(--border)',
              color: 'var(--text-muted)',
              borderRadius: 'var(--radius-panel)',
            }}
          >
            No flows configured yet. Open VeriKnot Studio to create or import a flow.
          </div>
        )}

        {summary && summary.flows.length > 0 && (
          <div className="space-y-3">
            {summary.flows.map((flow) => {
              const badge =
                flow.current_status === 'operational'
                  ? { label: 'Operational', bg: 'var(--pass-soft)', fg: 'var(--pass-strong)', Icon: CheckCircle2 }
                  : flow.current_status === 'degraded'
                    ? { label: 'Degraded', bg: 'var(--pending-soft)', fg: 'var(--pending-strong)', Icon: AlertTriangle }
                    : flow.current_status === 'outage'
                      ? { label: 'Outage', bg: 'var(--fail-soft)', fg: 'var(--fail-strong)', Icon: XCircle }
                      : { label: 'No data', bg: 'var(--surface-2)', fg: 'var(--text-muted)', Icon: CircleHelp };
              const BadgeIcon = badge.Icon;

              return (
                <div
                  key={flow.flow_id}
                  className="space-y-3 border p-4"
                  style={{
                    background: 'var(--surface-1)',
                    borderColor: 'var(--border)',
                    borderRadius: 'var(--radius-panel)',
                  }}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="text-[14px] font-semibold">{flow.name}</span>
                        <span
                          className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium"
                          style={{
                            background: badge.bg,
                            color: badge.fg,
                            borderRadius: 'var(--radius-chip)',
                          }}
                        >
                          <BadgeIcon className="h-3 w-3" />
                          {badge.label}
                        </span>
                        {flow.in_maintenance && (
                          <span
                            className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium"
                            style={{
                              background: 'var(--pending-soft)',
                              color: 'var(--pending-strong)',
                              borderRadius: 'var(--radius-chip)',
                            }}
                          >
                            Maintenance
                          </span>
                        )}
                      </div>
                      <div className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                        {flow.cron_expr ? humanizeCron(flow.cron_expr) : 'Manual schedule'}
                        {flow.last_run_at ? ` · Last check ${formatRelativeTime(flow.last_run_at)}` : ''}
                      </div>
                    </div>

                    <div className="flex items-center gap-5 text-[12px]">
                      <div>
                        <div style={{ color: 'var(--text-faint)' }}>Uptime</div>
                        <div className="font-mono font-semibold tabular-nums">
                          {flow.uptime_pct !== null ? `${flow.uptime_pct.toFixed(1)}%` : '—'}
                        </div>
                      </div>
                      <div>
                        <div style={{ color: 'var(--text-faint)' }}>p95</div>
                        <div className="font-mono font-semibold tabular-nums">
                          {flow.p95_ms !== null ? formatDuration(flow.p95_ms) : '—'}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* 30-run heartbeat bar */}
                  <div className="flex items-center gap-1" aria-label={`Recent checks for ${flow.name}`}>
                    {Array.from({ length: Math.max(0, 30 - flow.recent_runs.length) }).map((_, i) => (
                      <span
                        key={`empty-${i}`}
                        className="h-5 flex-1"
                        style={{
                          background: 'var(--surface-2)',
                          borderRadius: '2px',
                        }}
                      />
                    ))}
                    {flow.recent_runs.map((tick) => {
                      const pass = tick.status === 'PASSED';
                      return (
                        <span
                          key={tick.run_id}
                          title={`${tick.status} · ${formatDuration(tick.duration_ms)} · ${new Date(
                            tick.started_at
                          ).toLocaleString()}`}
                          className="h-5 flex-1 transition-opacity hover:opacity-80"
                          style={{
                            background: pass ? 'var(--pass)' : 'var(--fail)',
                            borderRadius: '2px',
                          }}
                        />
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {summary?.branding?.show_incidents !== false &&
          summary?.incidents &&
          summary.incidents.length > 0 && (
            <section className="space-y-3 pt-2">
              <h2 className="text-[13px] font-semibold" style={{ color: 'var(--text)' }}>
                Incidents
              </h2>
              <div className="space-y-2.5">
                {summary.incidents.map((inc) => {
                  const isResolved = inc.status === 'resolved';
                  return (
                    <div
                      key={inc.id}
                      className="space-y-2 border p-4"
                      style={{
                        background: 'var(--surface-1)',
                        borderColor: 'var(--border)',
                        borderRadius: 'var(--radius-panel)',
                      }}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold"
                            style={{
                              background: isResolved ? 'var(--pass-soft)' : 'var(--fail-soft)',
                              color: isResolved ? 'var(--pass-strong)' : 'var(--fail-strong)',
                              borderRadius: 'var(--radius-chip)',
                            }}
                          >
                            {isResolved ? (
                              <CheckCircle2 className="h-3 w-3" />
                            ) : (
                              <AlertTriangle className="h-3 w-3" />
                            )}
                            {inc.status}
                          </span>
                          <span className="text-[13px] font-semibold" style={{ color: 'var(--text)' }}>
                            {inc.title}
                          </span>
                        </div>
                        <span className="text-[11px]" style={{ color: 'var(--text-faint)' }}>
                          {inc.flow_name ?? inc.flow_id} · {new Date(inc.started_at).toLocaleString()}
                        </span>
                      </div>
                      <div
                        className="space-y-1 border-l-2 pl-3"
                        style={{ borderColor: 'var(--border)' }}
                      >
                        {inc.updates.map((upd) => (
                          <div key={upd.id} className="text-[12px]">
                            <span className="font-semibold" style={{ color: 'var(--text)' }}>
                              {upd.status}
                            </span>{' '}
                            <span style={{ color: 'var(--text-muted)' }}>— {upd.message}</span>{' '}
                            <span className="text-[11px]" style={{ color: 'var(--text-faint)' }}>
                              ({new Date(upd.created_at).toLocaleString()})
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
      </main>
    </div>
  );
}
