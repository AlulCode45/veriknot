import { useEffect, useState } from 'react';
import { Plus, Save, Trash2 } from 'lucide-react';
import { api } from '../../api';
import type { StatusPageConfig, StoredFlow, StoredIncident } from '../../types';
import { CustomSelect } from '../ui/CustomSelect';
import { StatusGlyph } from '../ui/VeriKnotGlyphs';

interface IncidentsStatusSectionProps {
  flows: StoredFlow[];
  onToast: (tone: 'success' | 'error' | 'info', message: string) => void;
}

const STATUS_OPTIONS = [
  { value: 'investigating', label: 'Investigating' },
  { value: 'identified', label: 'Identified' },
  { value: 'monitoring', label: 'Monitoring' },
  { value: 'resolved', label: 'Resolved' },
];

const SEVERITY_OPTIONS = [
  { value: 'minor', label: 'Minor' },
  { value: 'major', label: 'Major' },
  { value: 'critical', label: 'Critical' },
];

export function IncidentsStatusSection({ flows, onToast }: IncidentsStatusSectionProps) {
  const [config, setConfig] = useState<StatusPageConfig>({
    title: 'VeriKnot Status',
    description: 'Real-time synthetic monitoring and service health',
    logo_url: '',
    show_incidents: true,
  });
  const [savingCfg, setSavingCfg] = useState(false);

  const [incidents, setIncidents] = useState<StoredIncident[]>([]);
  const [loadingInc, setLoadingInc] = useState(true);

  const [newFlowId, setNewFlowId] = useState(flows[0]?.id ?? '');
  const [newTitle, setNewTitle] = useState('');
  const [newSeverity, setNewSeverity] = useState('major');
  const [newMessage, setNewMessage] = useState('');
  const [creating, setCreating] = useState(false);

  const [updateDrafts, setUpdateDrafts] = useState<
    Record<string, { status: string; message: string }>
  >({});

  const loadAll = async () => {
    setLoadingInc(true);
    try {
      const [cfg, list] = await Promise.all([
        api.getStatusPageConfig(),
        api.listIncidents(true, 50),
      ]);
      setConfig({
        ...cfg,
        logo_url: cfg.logo_url ?? '',
      });
      setIncidents(list);
    } catch (err) {
      onToast('error', String(err));
    } finally {
      setLoadingInc(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  useEffect(() => {
    if (!newFlowId && flows.length > 0) {
      setNewFlowId(flows[0].id);
    }
  }, [flows, newFlowId]);

  const handleSaveConfig = async () => {
    setSavingCfg(true);
    try {
      const saved = await api.saveStatusPageConfig({
        title: config.title.trim() || 'VeriKnot Status',
        description: config.description.trim(),
        logo_url: config.logo_url?.trim() || null,
        show_incidents: config.show_incidents,
      });
      setConfig({ ...saved, logo_url: saved.logo_url ?? '' });
      onToast('success', 'Status page settings saved');
    } catch (err) {
      onToast('error', String(err));
    } finally {
      setSavingCfg(false);
    }
  };

  const handleCreateIncident = async () => {
    if (!newFlowId || !newTitle.trim() || !newMessage.trim()) {
      onToast('error', 'Select a flow and enter both title and initial message.');
      return;
    }
    setCreating(true);
    try {
      const created = await api.createIncident({
        flow_id: newFlowId,
        title: newTitle.trim(),
        severity: newSeverity,
        message: newMessage.trim(),
      });
      setIncidents((prev) => [created, ...prev]);
      setNewTitle('');
      setNewMessage('');
      onToast('success', 'Incident created');
    } catch (err) {
      onToast('error', String(err));
    } finally {
      setCreating(false);
    }
  };

  const handlePostUpdate = async (inc: StoredIncident) => {
    const draft = updateDrafts[inc.id] ?? { status: 'monitoring', message: '' };
    if (!draft.message.trim()) {
      onToast('error', 'Update message is required.');
      return;
    }
    try {
      const updated = await api.addIncidentUpdate(inc.id, draft.status, draft.message.trim());
      setIncidents((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
      setUpdateDrafts((prev) => ({
        ...prev,
        [inc.id]: { status: updated.status, message: '' },
      }));
      onToast('success', 'Incident updated');
    } catch (err) {
      onToast('error', String(err));
    }
  };

  const handleDeleteIncident = async (id: string) => {
    try {
      await api.deleteIncident(id);
      setIncidents((prev) => prev.filter((x) => x.id !== id));
      onToast('info', 'Incident deleted');
    } catch (err) {
      onToast('error', String(err));
    }
  };

  const flowOptions = flows.map((f) => ({ value: f.id, label: f.name }));

  return (
    <div className="space-y-6">
      <section
        className="space-y-3 border p-4"
        style={{
          background: 'var(--surface-1)',
          borderColor: 'var(--border)',
          borderRadius: 'var(--radius-panel)',
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-[13px] font-semibold" style={{ color: 'var(--text)' }}>
              Public Status Page Branding
            </h3>
            <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
              Customize the title, description, and incident visibility on /status.
            </p>
          </div>
          <button
            type="button"
            disabled={savingCfg}
            onClick={handleSaveConfig}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-white disabled:opacity-50"
            style={{ background: 'var(--accent)', borderRadius: 'var(--radius-control)' }}
          >
            <Save className="h-3.5 w-3.5" />
            {savingCfg ? 'Saving...' : 'Save branding'}
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="space-y-1">
            <span className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
              Page title
            </span>
            <input
              type="text"
              value={config.title}
              onChange={(e) => setConfig({ ...config, title: e.target.value })}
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
              Logo URL (optional https://)
            </span>
            <input
              type="url"
              value={config.logo_url ?? ''}
              onChange={(e) => setConfig({ ...config, logo_url: e.target.value })}
              placeholder="https://example.com/logo.png"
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
        </div>

        <label className="block space-y-1">
          <span className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
            Description
          </span>
          <input
            type="text"
            value={config.description}
            onChange={(e) => setConfig({ ...config, description: e.target.value })}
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

        <label className="inline-flex items-center gap-2 text-[12px]" style={{ color: 'var(--text)' }}>
          <input
            type="checkbox"
            checked={config.show_incidents}
            onChange={(e) => setConfig({ ...config, show_incidents: e.target.checked })}
          />
          Show incident timeline on public status page
        </label>
      </section>

      <section
        className="space-y-3 border p-4"
        style={{
          background: 'var(--surface-1)',
          borderColor: 'var(--border)',
          borderRadius: 'var(--radius-panel)',
        }}
      >
        <h3 className="text-[13px] font-semibold" style={{ color: 'var(--text)' }}>
          Report Manual Incident
        </h3>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="space-y-1">
            <span className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
              Flow
            </span>
            <CustomSelect
              ariaLabel="Select flow for incident"
              value={newFlowId}
              onChange={setNewFlowId}
              options={flowOptions}
            />
          </div>
          <div className="space-y-1">
            <span className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
              Severity
            </span>
            <CustomSelect
              ariaLabel="Select incident severity"
              value={newSeverity}
              onChange={setNewSeverity}
              options={SEVERITY_OPTIONS}
            />
          </div>
          <label className="space-y-1">
            <span className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
              Title
            </span>
            <input
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Elevated 503 errors on checkout"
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
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={newMessage}
            onChange={(e) => setNewMessage(e.target.value)}
            placeholder="Initial investigation note..."
            className="min-w-[220px] flex-1 border px-2.5 text-[13px]"
            style={{
              height: 'var(--control-h)',
              background: 'var(--surface-2)',
              borderColor: 'var(--border)',
              color: 'var(--text)',
              borderRadius: 'var(--radius-control)',
            }}
          />
          <button
            type="button"
            disabled={creating || flows.length === 0}
            onClick={handleCreateIncident}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-white disabled:opacity-50"
            style={{ background: 'var(--accent)', borderRadius: 'var(--radius-control)' }}
          >
            <Plus className="h-3.5 w-3.5" />
            {creating ? 'Creating...' : 'Open incident'}
          </button>
        </div>
      </section>

      <section className="space-y-3">
        <h3 className="text-[13px] font-semibold" style={{ color: 'var(--text)' }}>
          Incidents ({incidents.length})
        </h3>
        {loadingInc ? (
          <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
            Loading incidents...
          </p>
        ) : incidents.length === 0 ? (
          <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
            No incidents recorded yet. Incidents also open automatically when an alert rule triggers FAILURE.
          </p>
        ) : (
          incidents.map((inc) => {
            const isResolved = inc.status === 'resolved';
            const draft = updateDrafts[inc.id] ?? {
              status: isResolved ? 'resolved' : 'monitoring',
              message: '',
            };
            return (
              <div
                key={inc.id}
                className="space-y-3 border p-4"
                style={{
                  background: 'var(--surface-1)',
                  borderColor: 'var(--border)',
                  borderRadius: 'var(--radius-panel)',
                }}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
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
                          <StatusGlyph status="passed" className="h-3 w-3" />
                        ) : (
                          <StatusGlyph status="degraded" className="h-3 w-3" />
                        )}
                        {inc.status}
                      </span>
                      <span
                        className="border px-1.5 py-0.5 font-mono text-[11px]"
                        style={{
                          background: 'var(--surface-2)',
                          borderColor: 'var(--border)',
                          color: 'var(--text-muted)',
                          borderRadius: 'var(--radius-chip)',
                        }}
                      >
                        {inc.severity}
                      </span>
                      <span className="text-[13px] font-semibold" style={{ color: 'var(--text)' }}>
                        {inc.title}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px]" style={{ color: 'var(--text-faint)' }}>
                      Flow: {inc.flow_name ?? inc.flow_id} · Started{' '}
                      {new Date(inc.started_at).toLocaleString()}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteIncident(inc.id)}
                    aria-label={`Delete incident ${inc.title}`}
                    className="inline-flex h-7 w-7 items-center justify-center border"
                    style={{
                      background: 'var(--surface-2)',
                      borderColor: 'var(--border)',
                      color: 'var(--fail-strong)',
                      borderRadius: 'var(--radius-control)',
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="space-y-1.5 border-l-2 pl-3" style={{ borderColor: 'var(--border)' }}>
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

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <div className="w-36">
                    <CustomSelect
                      ariaLabel={`Select status for incident ${inc.title}`}
                      value={draft.status}
                      onChange={(status) =>
                        setUpdateDrafts((prev) => ({
                          ...prev,
                          [inc.id]: { ...draft, status },
                        }))
                      }
                      options={STATUS_OPTIONS}
                    />
                  </div>
                  <input
                    type="text"
                    value={draft.message}
                    onChange={(e) =>
                      setUpdateDrafts((prev) => ({
                        ...prev,
                        [inc.id]: { ...draft, message: e.target.value },
                      }))
                    }
                    placeholder="Post status update or resolution note..."
                    className="min-w-[180px] flex-1 border px-2.5 text-[12px]"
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
                    onClick={() => handlePostUpdate(inc)}
                    className="border px-2.5 text-[12px] font-medium"
                    style={{
                      height: 'var(--control-h-sm)',
                      background: 'var(--surface-2)',
                      borderColor: 'var(--border)',
                      color: 'var(--text)',
                      borderRadius: 'var(--radius-control)',
                    }}
                  >
                    Post update
                  </button>
                </div>
              </div>
            );
          })
        )}
      </section>
    </div>
  );
}
