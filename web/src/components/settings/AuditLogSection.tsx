import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { api } from '../../api';
import type { StoredAuditLog } from '../../types';
import { CustomSelect } from '../ui/CustomSelect';

interface AuditLogSectionProps {
  onToast: (tone: 'success' | 'error' | 'info', message: string) => void;
}

const RESOURCE_FILTERS = [
  { value: '', label: 'All resources' },
  { value: 'flow', label: 'Flows' },
  { value: 'incident', label: 'Incidents' },
  { value: 'environment', label: 'Environments' },
  { value: 'alert_channel', label: 'Alert Channels' },
  { value: 'alert_rule', label: 'Alert Rules' },
  { value: 'maintenance', label: 'Maintenance' },
  { value: 'status_config', label: 'Status Branding' },
];

export function AuditLogSection({ onToast }: AuditLogSectionProps) {
  const [logs, setLogs] = useState<StoredAuditLog[]>([]);
  const [resourceFilter, setResourceFilter] = useState('');
  const [loading, setLoading] = useState(true);

  const loadLogs = async (filter: string) => {
    setLoading(true);
    try {
      const items = await api.listAuditLogs(100, filter || undefined);
      setLogs(items);
    } catch (err) {
      onToast('error', String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadLogs(resourceFilter);
  }, [resourceFilter]);

  return (
    <section
      className="space-y-3 border p-4"
      style={{
        background: 'var(--surface-1)',
        borderColor: 'var(--border)',
        borderRadius: 'var(--radius-panel)',
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-[13px] font-semibold" style={{ color: 'var(--text)' }}>
            Audit Log
          </h3>
          <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
            Recent administrative actions across flows, secrets, alerts, and incidents.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="w-44">
            <CustomSelect
              ariaLabel="Filter audit logs by resource"
              value={resourceFilter}
              onChange={setResourceFilter}
              options={RESOURCE_FILTERS}
            />
          </div>
          <button
            type="button"
            onClick={() => void loadLogs(resourceFilter)}
            aria-label="Refresh audit log"
            className="inline-flex items-center gap-1.5 border px-2.5 text-[12px] font-medium"
            style={{
              height: 'var(--control-h-sm)',
              background: 'var(--surface-2)',
              borderColor: 'var(--border)',
              color: 'var(--text)',
              borderRadius: 'var(--radius-control)',
            }}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {loading ? (
        <p className="py-4 text-[12px]" style={{ color: 'var(--text-muted)' }}>
          Loading audit log...
        </p>
      ) : logs.length === 0 ? (
        <p className="py-4 text-[12px]" style={{ color: 'var(--text-muted)' }}>
          No audit events recorded yet.
        </p>
      ) : (
        <div className="overflow-x-auto border" style={{ borderColor: 'var(--border)', borderRadius: 'var(--radius-control)' }}>
          <table className="w-full border-collapse text-left text-[12px]">
            <thead>
              <tr style={{ background: 'var(--surface-2)', color: 'var(--text-muted)' }}>
                <th className="border-b px-3 py-2 font-semibold" style={{ borderColor: 'var(--border)' }}>
                  Time
                </th>
                <th className="border-b px-3 py-2 font-semibold" style={{ borderColor: 'var(--border)' }}>
                  Action
                </th>
                <th className="border-b px-3 py-2 font-semibold" style={{ borderColor: 'var(--border)' }}>
                  Resource
                </th>
                <th className="border-b px-3 py-2 font-semibold" style={{ borderColor: 'var(--border)' }}>
                  Details
                </th>
              </tr>
            </thead>
            <tbody>
              {logs.map((entry) => (
                <tr key={entry.id} className="border-b last:border-b-0" style={{ borderColor: 'var(--border)' }}>
                  <td className="whitespace-nowrap px-3 py-2 font-mono text-[11px]" style={{ color: 'var(--text-faint)' }}>
                    {new Date(entry.created_at).toLocaleString()}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 font-mono text-[11px] font-semibold" style={{ color: 'var(--text)' }}>
                    {entry.action}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {entry.resource_type}/{entry.resource_id}
                  </td>
                  <td className="max-w-xs truncate px-3 py-2 font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {entry.details_json ? JSON.stringify(entry.details_json) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
