import { useEffect, useState } from 'react';
import { api } from '../../api';
import { humanizeCron } from '../../lib/cronHuman';
import type { FlowSpec, StoredFlow } from '../../types';
import { CustomSelect } from '../ui/CustomSelect';
import { AlertsSection } from './AlertsSection';
import { AuditLogSection } from './AuditLogSection';
import { EnvironmentsSection } from './EnvironmentsSection';
import { HeartbeatsSection } from './HeartbeatsSection';
import { IncidentsStatusSection } from './IncidentsStatusSection';

interface SettingsViewProps {
  flowId: string | null;
  flows: StoredFlow[];
  spec: FlowSpec | null;
  onChangeSpec: (next: FlowSpec) => void;
  onOpenYaml: () => void;
  onToast: (tone: 'success' | 'error' | 'info', message: string) => void;
}

export function SettingsView({
  flowId,
  flows,
  spec,
  onChangeSpec,
  onOpenYaml,
  onToast,
}: SettingsViewProps) {
  const [section, setSection] = useState<
    'general' | 'environments' | 'alerts' | 'heartbeats' | 'incidents' | 'audit'
  >('general');
  const [traceTpl, setTraceTpl] = useState('');
  const [savingObs, setSavingObs] = useState(false);

  useEffect(() => {
    void api
      .getObservabilityConfig()
      .then((cfg) => setTraceTpl(cfg.trace_url_template ?? ''))
      .catch(() => {});
  }, []);

  const handleSaveObs = async () => {
    setSavingObs(true);
    try {
      const saved = await api.saveObservabilityConfig({
        trace_url_template: traceTpl.trim() || null,
      });
      setTraceTpl(saved.trace_url_template ?? '');
      onToast('success', 'Observability settings saved');
    } catch (err) {
      onToast('error', String(err));
    } finally {
      setSavingObs(false);
    }
  };

  if (!spec && section === 'general') {
    return (
      <div className="p-6 text-[13px]" style={{ color: 'var(--text-muted)' }}>
        Fix YAML errors before editing flow settings.
      </div>
    );
  }

  const cron = spec?.schedule?.cron ?? '';
  const overlap = spec?.schedule?.overlap_policy ?? 'skip_if_running';
  const maxRetries = spec?.retry_policy?.max_retries ?? 0;
  const backoffMs = spec?.retry_policy?.backoff_ms ?? 1000;
  const sectionTitles = {
    general: 'Flow & schedule',
    environments: 'Environments & secrets',
    alerts: 'Alert channels',
    heartbeats: 'Passive heartbeats',
    incidents: 'Incidents & status',
    audit: 'Audit log',
  } as const;
  const sectionDescriptions = {
    general: 'Configure flow identity, execution schedule, retries, and tracing.',
    environments: 'Manage runtime variables and secrets by deployment environment.',
    alerts: 'Route failure notifications and configure alert thresholds.',
    heartbeats: 'Monitor cron jobs and background tasks with /hb/:token dead man’s switches.',
    incidents: 'Review incidents and manage public status information.',
    audit: 'Review operational changes and administrative activity.',
  } as const;

  return (
    <div className="vk-settings-layout">
      <nav className="vk-settings-nav" aria-label="Settings sections">
        <div className="vk-settings-nav-heading">Configuration</div>
        {(
          [
            { id: 'general', label: 'Flow & schedule' },
            { id: 'environments', label: 'Environments' },
            { id: 'alerts', label: 'Alert channels' },
            { id: 'heartbeats', label: 'Heartbeats' },
            { id: 'incidents', label: 'Incidents & status' },
            { id: 'audit', label: 'Audit log' },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setSection(item.id)}
            aria-current={section === item.id ? 'page' : undefined}
            className={`vk-settings-nav-item${section === item.id ? ' is-active' : ''}`}
          >
            {item.label}
          </button>
        ))}
      </nav>

      <main className="vk-settings-content">
        <div className="vk-settings-page-heading">
          <div>
            <h2>{sectionTitles[section]}</h2>
            <p>{sectionDescriptions[section]}</p>
          </div>
          <button
            type="button"
            onClick={onOpenYaml}
            className="border px-3 py-1.5 text-[12px] font-medium"
            style={{
              background: 'var(--surface-1)',
              borderColor: 'var(--border)',
              color: 'var(--text)',
              borderRadius: 'var(--radius-control)',
            }}
          >
            Edit as YAML
          </button>
        </div>

        {section === 'environments' && <EnvironmentsSection onToast={onToast} />}
        {section === 'alerts' && <AlertsSection flowId={flowId} onToast={onToast} />}
        {section === 'heartbeats' && <HeartbeatsSection onToast={onToast} />}
        {section === 'incidents' && <IncidentsStatusSection flows={flows} onToast={onToast} />}
        {section === 'audit' && <AuditLogSection onToast={onToast} />}

        {section === 'general' && spec && (
          <>
        <div className="vk-settings-form-grid">
        <section className="vk-settings-card space-y-3">
          <h3 className="text-[13px] font-semibold" style={{ color: 'var(--text)' }}>
            General
          </h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="space-y-1">
              <span className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
                Flow name
              </span>
              <input
                type="text"
                value={spec.name}
                onChange={(e) => onChangeSpec({ ...spec, name: e.target.value })}
                className="w-full border px-2.5 text-[13px]"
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
                Flow ID
              </span>
              <input
                type="text"
                value={spec.id}
                onChange={(e) => onChangeSpec({ ...spec, id: e.target.value })}
                className="w-full border px-2.5 font-mono text-[12px]"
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
          <label className="block space-y-1">
            <span className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
              Description
            </span>
            <input
              type="text"
              value={spec.description ?? ''}
              onChange={(e) => onChangeSpec({ ...spec, description: e.target.value })}
              placeholder="Optional summary of what this flow verifies"
              className="w-full border px-2.5 text-[13px]"
              style={{
                height: 'var(--control-h)',
                background: 'var(--surface-2)',
                borderColor: 'var(--border)',
                color: 'var(--text)',
                borderRadius: 'var(--radius-control)',
              }}
            />
          </label>
        </section>

        {/* Schedule & Overlap */}
        <section className="vk-settings-card space-y-3">
          <h3 className="text-[13px] font-semibold" style={{ color: 'var(--text)' }}>
            Schedule
          </h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="space-y-1">
              <span className="flex items-center justify-between gap-2 text-[12px] font-medium">
                <span style={{ color: 'var(--text-muted)' }}>Cron expression</span>
                <span className="whitespace-nowrap text-[11px]" style={{ color: 'var(--accent)' }}>
                  {humanizeCron(cron)}
                </span>
              </span>
              <input
                type="text"
                value={cron}
                onChange={(e) =>
                  onChangeSpec({
                    ...spec,
                    schedule: e.target.value.trim()
                      ? { ...spec.schedule, cron: e.target.value, overlap_policy: overlap }
                      : undefined,
                  })
                }
                placeholder="*/1 * * * *"
                className="w-full border px-2.5 font-mono text-[12px]"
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
                Overlap policy
              </span>
              <CustomSelect
                value={overlap}
                onChange={(val) =>
                  onChangeSpec({
                    ...spec,
                    schedule: { cron: cron || '*/1 * * * *', overlap_policy: val },
                  })
                }
                ariaLabel="Overlap policy"
                options={[
                  {
                    value: 'skip_if_running',
                    label: 'Skip if running',
                    description: 'Prevent overlapping executions when previous run is still active',
                  },
                  {
                    value: 'allow',
                    label: 'Allow overlap',
                    description: 'Run concurrently even if previous run has not finished',
                  },
                ]}
              />
            </div>
          </div>
        </section>

        {/* Retry Policy */}
        <section className="vk-settings-card space-y-3">
          <h3 className="text-[13px] font-semibold" style={{ color: 'var(--text)' }}>
            Retry policy
          </h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="space-y-1">
              <span className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
                Max retries per step
              </span>
              <input
                type="number"
                min={0}
                max={10}
                value={maxRetries}
                onChange={(e) =>
                  onChangeSpec({
                    ...spec,
                    retry_policy: {
                      ...spec.retry_policy,
                      max_retries: Math.max(0, Number(e.target.value) || 0),
                      backoff_ms: backoffMs,
                    },
                  })
                }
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
                Backoff delay (ms)
              </span>
              <input
                type="number"
                min={0}
                step={100}
                value={backoffMs}
                onChange={(e) =>
                  onChangeSpec({
                    ...spec,
                    retry_policy: {
                      ...spec.retry_policy,
                      max_retries: maxRetries,
                      backoff_ms: Math.max(0, Number(e.target.value) || 0),
                    },
                  })
                }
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
        </section>

        {/* Observability & Tracing */}
        <section className="vk-settings-card vk-settings-tracing-card space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-[13px] font-semibold" style={{ color: 'var(--text)' }}>
                OpenTelemetry Tracing
              </h3>
              <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                VeriKnot injects W3C <code className="font-mono">traceparent</code> on HTTP/GraphQL requests. Configure your tracer URL to jump directly from failed runs.
              </p>
            </div>
            <button
              type="button"
              disabled={savingObs}
              onClick={() => void handleSaveObs()}
              className="px-3 py-1.5 text-[12px] font-semibold text-white disabled:opacity-50"
              style={{ background: 'var(--accent)', borderRadius: 'var(--radius-control)' }}
            >
              {savingObs ? 'Saving...' : 'Save'}
            </button>
          </div>
          <label className="block space-y-1">
            <span className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
              Trace URL template
            </span>
            <input
              type="url"
              value={traceTpl}
              onChange={(e) => setTraceTpl(e.target.value)}
              placeholder="https://jaeger.example.com/trace/{{trace_id}}"
              className="w-full border px-2.5 font-mono text-[12px]"
              style={{
                height: 'var(--control-h)',
                background: 'var(--surface-2)',
                borderColor: 'var(--border)',
                color: 'var(--text)',
                borderRadius: 'var(--radius-control)',
              }}
            />
          </label>
        </section>
        </div>
          </>
        )}
      </main>
    </div>
  );
}
