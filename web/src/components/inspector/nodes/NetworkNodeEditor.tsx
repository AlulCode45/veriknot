import { CustomSelect } from '../../ui/CustomSelect';
import { TemplateInput } from '../TemplateInput';
import type { NodeEditorProps } from './types';

export function TcpNodeEditor({ node, flowVars, updateConfig }: NodeEditorProps) {
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-2">
        <div className="col-span-2 space-y-1.5">
          <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
            Host
          </span>
          <TemplateInput
            value={String(node.config?.host ?? '')}
            onChange={(val) => updateConfig({ host: val })}
            flowVars={flowVars}
            placeholder="db.internal.example.com"
            ariaLabel="TCP host"
          />
        </div>
        <label className="block space-y-1.5">
          <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
            Port
          </span>
          <input
            type="number"
            min={1}
            max={65535}
            value={Number(node.config?.port ?? 5432)}
            onChange={(e) => updateConfig({ port: Number(e.target.value) || 80 })}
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

      <div className="space-y-1.5">
        <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
          Send payload (optional)
        </span>
        <TemplateInput
          value={String(node.config?.send ?? '')}
          onChange={(val) => updateConfig({ send: val || undefined })}
          flowVars={flowVars}
          placeholder="PING\r\n"
          ariaLabel="TCP send payload"
        />
      </div>

      <label className="flex items-center justify-between text-[12px]">
        <span style={{ color: 'var(--text)' }}>Read banner response</span>
        <input
          type="checkbox"
          checked={Boolean(node.config?.expect_banner)}
          onChange={(e) => updateConfig({ expect_banner: e.target.checked })}
        />
      </label>

      <label className="block space-y-1.5">
        <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
          Timeout (ms)
        </span>
        <input
          type="number"
          min={100}
          value={Number(node.config?.timeout_ms ?? 5000)}
          onChange={(e) => updateConfig({ timeout_ms: Number(e.target.value) || 5000 })}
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
  );
}

export function DnsNodeEditor({ node, flowVars, updateConfig }: NodeEditorProps) {
  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
          Hostname
        </span>
        <TemplateInput
          value={String(node.config?.host ?? '')}
          onChange={(val) => updateConfig({ host: val })}
          flowVars={flowVars}
          placeholder="api.example.com"
          ariaLabel="DNS hostname"
        />
      </div>

      <div className="space-y-1.5">
        <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
          Record type
        </span>
        <CustomSelect
          value={String(node.config?.record_type ?? 'ANY')}
          onChange={(val) => updateConfig({ record_type: val })}
          ariaLabel="DNS record type"
          options={[
            { value: 'ANY', label: 'Any (A or AAAA)' },
            { value: 'A', label: 'A (IPv4)' },
            { value: 'AAAA', label: 'AAAA (IPv6)' },
          ]}
        />
      </div>

      <div className="space-y-1.5">
        <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
          Expected IP (optional)
        </span>
        <TemplateInput
          value={String(node.config?.expect_ip ?? '')}
          onChange={(val) => updateConfig({ expect_ip: val || undefined })}
          flowVars={flowVars}
          placeholder="93.184.216.34"
          ariaLabel="Expected resolved IP"
        />
      </div>

      <label className="block space-y-1.5">
        <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
          Timeout (ms)
        </span>
        <input
          type="number"
          min={100}
          value={Number(node.config?.timeout_ms ?? 5000)}
          onChange={(e) => updateConfig({ timeout_ms: Number(e.target.value) || 5000 })}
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
  );
}

export function TlsNodeEditor({ node, flowVars, updateConfig }: NodeEditorProps) {
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-2">
        <div className="col-span-2 space-y-1.5">
          <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
            Host
          </span>
          <TemplateInput
            value={String(node.config?.host ?? '')}
            onChange={(val) => updateConfig({ host: val })}
            flowVars={flowVars}
            placeholder="api.example.com"
            ariaLabel="TLS host"
          />
        </div>
        <label className="block space-y-1.5">
          <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
            Port
          </span>
          <input
            type="number"
            min={1}
            max={65535}
            value={Number(node.config?.port ?? 443)}
            onChange={(e) => updateConfig({ port: Number(e.target.value) || 443 })}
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

      <div className="grid grid-cols-2 gap-2">
        <label className="block space-y-1.5">
          <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
            Min days valid
          </span>
          <input
            type="number"
            min={0}
            value={Number(node.config?.min_days_remaining ?? 14)}
            onChange={(e) =>
              updateConfig({ min_days_remaining: Math.max(0, Number(e.target.value) || 0) })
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
        <label className="block space-y-1.5">
          <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
            Timeout (ms)
          </span>
          <input
            type="number"
            min={100}
            value={Number(node.config?.timeout_ms ?? 10000)}
            onChange={(e) => updateConfig({ timeout_ms: Number(e.target.value) || 10000 })}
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
    </div>
  );
}
