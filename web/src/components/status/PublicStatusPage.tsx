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
        fg: 'var(--pass-strong)',
        Icon: CheckCircle2,
      };
    }
    if (s === 'degraded') {
      return {
        label: 'Partial degradation detected',
        bg: 'var(--pending-soft)',
        fg: 'var(--pending-strong)',
        Icon: AlertTriangle,
      };
    }
    if (s === 'outage') {
      return {
        label: 'Active incident detected',
        bg: 'var(--fail-soft)',
        fg: 'var(--fail-strong)',
        Icon: XCircle,
      };
    }
    return {
      label: 'No checks recorded yet',
      bg: 'var(--surface-2)',
      fg: 'var(--text-muted)',
      Icon: CircleHelp,
    };
  })();

  const OverallIcon = overallMeta.Icon;
  const flowCounts = summary?.flows.reduce(
    (counts, flow) => {
      counts.total += 1;
      if (flow.current_status === 'operational') counts.operational += 1;
      else if (flow.current_status === 'degraded') {
        counts.degraded += 1;
      } else if (flow.current_status === 'outage') {
        counts.outage += 1;
      }
      if (flow.current_status === 'degraded' || flow.current_status === 'outage') {
        counts.attention += 1;
      }
      return counts;
    },
    { total: 0, operational: 0, degraded: 0, outage: 0, attention: 0 }
  );
  const overallDescription =
    flowCounts && flowCounts.total > 0
      ? summary?.overall_status === 'operational'
        ? flowCounts.total === 1
          ? 'The monitored service is operating normally.'
          : `All ${flowCounts.total} monitored services are operating normally.`
        : summary?.overall_status === 'degraded'
          ? `${flowCounts.attention} of ${flowCounts.total} services ${flowCounts.attention === 1 ? 'needs' : 'need'} attention.`
          : summary?.overall_status === 'outage'
            ? `${flowCounts.outage} of ${flowCounts.total} services ${flowCounts.outage === 1 ? 'is' : 'are'} currently unavailable.`
            : 'Waiting for the first completed health checks.'
      : 'No monitored services are configured yet.';
  const incidents =
    summary?.branding?.show_incidents !== false ? summary?.incidents ?? [] : [];

  return (
    <div
      className="vk-public-status min-h-screen"
      style={{ background: 'var(--bg-canvas)', color: 'var(--text)' }}
    >
      <header
        className="vk-public-status-header sticky top-0 z-10 border-b"
        style={{ background: 'var(--surface-1)', borderColor: 'var(--border)' }}
      >
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            {summary?.branding?.logo_url && /^https?:\/\//i.test(summary.branding.logo_url) ? (
              <img
                src={summary.branding.logo_url}
                alt={summary.branding.title}
                className="h-7 w-7 object-contain"
                style={{ borderRadius: 'var(--radius-chip)' }}
              />
            ) : (
              <svg width="28" height="28" viewBox="0 0 32 32" aria-hidden="true">
                <rect x="0" y="0" width="32" height="32" rx="7" fill="var(--accent)" />
                <path
                  d="M 8 11 L 16 21 L 24 11"
                  fill="none"
                  stroke="#FFFFFF"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <circle cx="8" cy="11" r="2.2" fill="#FFFFFF" />
                <circle cx="16" cy="21" r="2.2" fill="#FFFFFF" />
                <circle cx="24" cy="11" r="2.2" fill="#FFFFFF" />
              </svg>
            )}
            <div>
              <div className="text-[13px] font-semibold leading-5">
                {summary?.branding?.title || 'VeriKnot Status'}
              </div>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {summary?.branding?.description || 'Service health and incident updates'}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2" aria-label="Status page controls">
            <div
              role="group"
              aria-label="History range"
              className="inline-flex border p-0.5 text-[11px]"
              style={{
                background: 'var(--surface-2)',
                borderColor: 'var(--border)',
                borderRadius: 'var(--radius-control)',
              }}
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
                  aria-pressed={windowHours === opt.hours}
                  className="min-w-9 px-2 py-1 font-medium transition-colors"
                  style={{
                    background: windowHours === opt.hours ? 'var(--surface-1)' : 'transparent',
                    color: windowHours === opt.hours ? 'var(--text)' : 'var(--text-muted)',
                    borderRadius: 'var(--radius-chip)',
                    boxShadow: windowHours === opt.hours ? 'var(--shadow-node)' : 'none',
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
              title="Refresh status"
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
              title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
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
              className="inline-flex h-8 items-center gap-1.5 border px-2.5 text-[12px] font-medium transition-colors hover:opacity-80"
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

      <main className="mx-auto max-w-5xl space-y-5 px-4 py-6 sm:px-6 sm:py-7">
        <div
          className="flex flex-wrap items-center justify-between gap-4 border p-4 sm:px-5"
          style={{
            background: 'var(--surface-1)',
            borderColor: 'var(--border)',
            borderLeft: `3px solid ${overallMeta.fg}`,
            borderRadius: 'var(--radius-panel)',
          }}
        >
          <div className="flex min-w-0 items-center gap-3">
            <div
              className="flex h-10 w-10 shrink-0 items-center justify-center"
              style={{
                background: overallMeta.bg,
                color: overallMeta.fg,
                borderRadius: 'var(--radius-control)',
              }}
            >
              <OverallIcon className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div
                className="text-[10px] font-semibold uppercase tracking-[0.12em]"
                style={{ color: 'var(--text-faint)' }}
              >
                Current status
              </div>
              <h1 className="text-[16px] font-semibold leading-6" style={{ color: 'var(--text)' }}>
                {overallMeta.label}
              </h1>
              <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                {overallDescription}
              </p>
            </div>
          </div>
          <div className="ml-13 text-[11px] sm:ml-0 sm:text-right">
            <div style={{ color: 'var(--text-faint)' }}>Last updated</div>
            <div className="font-medium tabular-nums" style={{ color: 'var(--text-muted)' }}>
              {summary ? formatRelativeTime(summary.generated_at) : 'Waiting for data'}
            </div>
            <div className="mt-0.5" style={{ color: 'var(--text-faint)' }}>
              Refreshes every 30 seconds
            </div>
          </div>
        </div>

        {summary && (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            {[
              {
                label: 'Monitored services',
                value: flowCounts?.total ?? 0,
                detail: 'Configured flows',
                color: 'var(--text)',
              },
              {
                label: 'Operational',
                value: flowCounts?.operational ?? 0,
                detail: 'Reporting healthy',
                color: 'var(--pass-strong)',
              },
              {
                label: 'Needs attention',
                value: flowCounts?.attention ?? 0,
                detail: 'Degraded or unavailable',
                color: flowCounts?.attention ? 'var(--pending-strong)' : 'var(--text-muted)',
              },
            ].map((metric) => (
              <div
                key={metric.label}
                className="flex items-center justify-between border px-4 py-3"
                style={{
                  background: 'var(--surface-1)',
                  borderColor: 'var(--border)',
                  borderRadius: 'var(--radius-panel)',
                }}
              >
                <div>
                  <div className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                    {metric.label}
                  </div>
                  <div className="mt-0.5 text-[10px]" style={{ color: 'var(--text-faint)' }}>
                    {metric.detail}
                  </div>
                </div>
                <div
                  className="font-mono text-[20px] font-semibold tabular-nums"
                  style={{ color: metric.color }}
                >
                  {metric.value}
                </div>
              </div>
            ))}
          </div>
        )}

        {loading && !summary && (
          <div className="space-y-3">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-28 animate-pulse border"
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
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 border p-3.5 text-[12px]"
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
              className="border px-2.5 py-1 text-[11px] font-medium"
              style={{
                background: 'var(--surface-1)',
                borderColor: 'var(--border)',
                color: 'var(--text)',
                borderRadius: 'var(--radius-control)',
              }}
            >
              Retry
            </button>
          </div>
        )}

        {summary && summary.flows.length === 0 && (
          <div
            className="border p-8 text-center"
            style={{
              background: 'var(--surface-1)',
              borderColor: 'var(--border)',
              borderRadius: 'var(--radius-panel)',
            }}
          >
            <div className="text-[13px] font-semibold" style={{ color: 'var(--text)' }}>
              No services are being monitored
            </div>
            <p className="mx-auto mt-1 max-w-md text-[12px]" style={{ color: 'var(--text-muted)' }}>
              Configure a verification flow in VeriKnot Studio to publish service health here.
            </p>
            <a
              href="/"
              className="mt-4 inline-flex h-8 items-center border px-3 text-[12px] font-medium"
              style={{
                background: 'var(--surface-1)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text)',
                borderRadius: 'var(--radius-control)',
              }}
            >
              Open Studio
            </a>
          </div>
        )}

        {summary && summary.flows.length > 0 && (
          <section className="space-y-2.5" aria-labelledby="service-health-heading">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2 id="service-health-heading" className="text-[14px] font-semibold">
                  Service health
                </h2>
                <p className="mt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  Health checks for the selected {windowHours === 24 ? '24 hours' : windowHours === 168 ? '7 days' : '30 days'}
                </p>
              </div>
              <div className="flex items-center gap-3 text-[10px]" style={{ color: 'var(--text-muted)' }}>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2" style={{ background: 'var(--pass)', borderRadius: '2px' }} />
                  Passed
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2" style={{ background: 'var(--fail)', borderRadius: '2px' }} />
                  Failed
                </span>
              </div>
            </div>
            <div
              className="overflow-hidden border"
              style={{
                background: 'var(--surface-1)',
                borderColor: 'var(--border)',
                borderRadius: 'var(--radius-panel)',
              }}
            >
              {summary.flows.map((flow, index) => {
                const badge =
                  flow.current_status === 'operational'
                    ? { label: 'Operational', bg: 'var(--pass-soft)', fg: 'var(--pass-strong)', Icon: CheckCircle2 }
                    : flow.current_status === 'degraded'
                      ? { label: 'Degraded', bg: 'var(--pending-soft)', fg: 'var(--pending-strong)', Icon: AlertTriangle }
                      : flow.current_status === 'outage'
                        ? { label: 'Outage', bg: 'var(--fail-soft)', fg: 'var(--fail-strong)', Icon: XCircle }
                        : { label: 'No data', bg: 'var(--surface-2)', fg: 'var(--text-muted)', Icon: CircleHelp };
                const BadgeIcon = badge.Icon;
                const emptyTicks = Math.max(0, 30 - flow.recent_runs.length);

                return (
                  <article
                    key={flow.flow_id}
                    className="px-4 py-4 sm:px-5"
                    style={{
                      borderBottom:
                        index < summary.flows.length - 1 ? '1px solid var(--border)' : undefined,
                    }}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="truncate text-[13px] font-semibold">{flow.name}</h3>
                          <span
                            className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium"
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
                              className="border px-2 py-0.5 text-[10px] font-medium"
                              style={{
                                background: 'var(--surface-2)',
                                borderColor: 'var(--border)',
                                color: 'var(--text-muted)',
                                borderRadius: 'var(--radius-chip)',
                              }}
                            >
                              Maintenance
                            </span>
                          )}
                        </div>
                        <div className="mt-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          {flow.cron_expr ? humanizeCron(flow.cron_expr) : 'Manual checks'}
                          <span className="px-1.5" aria-hidden="true">·</span>
                          {flow.last_run_at
                            ? `Last check ${formatRelativeTime(flow.last_run_at)}`
                            : 'No checks recorded'}
                        </div>
                      </div>

                      <dl className="grid min-w-36 grid-cols-2 gap-5 text-[11px]">
                        <div>
                          <dt style={{ color: 'var(--text-faint)' }}>Uptime</dt>
                          <dd className="mt-0.5 font-mono font-semibold tabular-nums">
                            {flow.uptime_pct !== null ? `${flow.uptime_pct.toFixed(1)}%` : '—'}
                          </dd>
                        </div>
                        <div>
                          <dt style={{ color: 'var(--text-faint)' }}>p95 latency</dt>
                          <dd className="mt-0.5 font-mono font-semibold tabular-nums">
                            {flow.p95_ms !== null ? formatDuration(flow.p95_ms) : '—'}
                          </dd>
                        </div>
                      </dl>
                    </div>

                    <div className="mt-3 border-t pt-3" style={{ borderColor: 'var(--border)' }}>
                      <div className="mb-1.5 flex items-center justify-between text-[10px]">
                        <span className="font-medium" style={{ color: 'var(--text-muted)' }}>
                          Recent checks
                        </span>
                        <span className="tabular-nums" style={{ color: 'var(--text-faint)' }}>
                          {flow.recent_runs.length} of 30
                        </span>
                      </div>
                      <div
                        className="flex items-center gap-1"
                        role="img"
                        aria-label={`Recent checks for ${flow.name}: ${flow.recent_runs.length} recorded`}
                      >
                        {Array.from({ length: emptyTicks }).map((_, i) => (
                          <span
                            key={`empty-${i}`}
                            className="h-3 flex-1"
                            title="No check recorded"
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
                              className="h-3 flex-1 transition-opacity hover:opacity-75"
                              style={{
                                background: pass ? 'var(--pass)' : 'var(--fail)',
                                borderRadius: '2px',
                              }}
                            />
                          );
                        })}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        )}

        {incidents.length > 0 && (
            <section className="space-y-2.5 pt-1" aria-labelledby="incidents-heading">
              <div className="flex items-baseline justify-between gap-2">
                <h2 id="incidents-heading" className="text-[14px] font-semibold">
                  Incident history
                </h2>
                <span className="text-[10px]" style={{ color: 'var(--text-faint)' }}>
                  {incidents.length} {incidents.length === 1 ? 'incident' : 'incidents'}
                </span>
              </div>
              <div
                className="overflow-hidden border"
                style={{
                  background: 'var(--surface-1)',
                  borderColor: 'var(--border)',
                  borderRadius: 'var(--radius-panel)',
                }}
              >
                {incidents.map((inc, index) => {
                  const isResolved = inc.status === 'resolved';
                  return (
                    <div
                      key={inc.id}
                      className="space-y-3 px-4 py-4 sm:px-5"
                      style={{
                        borderBottom:
                          index < incidents.length - 1 ? '1px solid var(--border)' : undefined,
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
                          <span className="text-[12px] font-semibold" style={{ color: 'var(--text)' }}>
                            {inc.title}
                          </span>
                        </div>
                        <span className="text-[10px] tabular-nums" style={{ color: 'var(--text-faint)' }}>
                          {inc.flow_name ?? inc.flow_id} · Started {formatRelativeTime(inc.started_at)}
                        </span>
                      </div>
                      <div
                        className="space-y-2 border-l pl-3"
                        style={{ borderColor: 'var(--border-strong)' }}
                      >
                        {inc.updates.map((upd) => (
                          <div key={upd.id} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[11px]">
                            <span className="font-medium capitalize" style={{ color: 'var(--text)' }}>
                              {upd.status}
                            </span>
                            <span className="min-w-0 flex-1" style={{ color: 'var(--text-muted)' }}>
                              {upd.message}
                            </span>
                            <time
                              className="text-[10px] tabular-nums"
                              dateTime={upd.created_at}
                              style={{ color: 'var(--text-faint)' }}
                            >
                              {formatRelativeTime(upd.created_at)}
                            </time>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

        <footer
          className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-[10px]"
          style={{ borderColor: 'var(--border)', color: 'var(--text-faint)' }}
        >
          <span>Service health provided by VeriKnot synthetic checks.</span>
          <span>Public service status</span>
        </footer>
      </main>
    </div>
  );
}
