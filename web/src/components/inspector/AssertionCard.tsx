import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  GripVertical,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';
import { ASSERTION_META } from '../../lib/nodeMeta';
import type { AssertionOutcome, AssertionRule } from '../../types';
import { CustomSelect } from '../ui/CustomSelect';
import { StatusGlyph } from '../ui/VeriKnotGlyphs';

interface AssertionCardProps {
  rule: AssertionRule;
  index: number;
  total: number;
  outcome?: AssertionOutcome;
  onChange: (patch: Partial<AssertionRule>) => void;
  onMove: (direction: -1 | 1) => void;
  onDelete: () => void;
}

const OPERATOR_OPTIONS: Record<string, { value: string; label: string }[]> = {
  latency_ms: [
    { value: 'lt', label: '< less than' },
    { value: 'lte', label: '<= at most' },
    { value: 'gt', label: '> greater than' },
    { value: 'gte', label: '>= at least' },
  ],
  jsonpath: [
    { value: 'exists', label: 'exists' },
    { value: 'eq', label: 'equals' },
    { value: 'neq', label: 'not equals' },
    { value: 'contains', label: 'contains' },
    { value: 'matches', label: 'matches regex' },
    { value: 'gt', label: '> greater than' },
    { value: 'lt', label: '< less than' },
  ],
  header: [
    { value: 'exists', label: 'exists' },
    { value: 'eq', label: 'equals' },
    { value: 'contains', label: 'contains' },
    { value: 'matches', label: 'matches regex' },
  ],
};

export function AssertionCard({
  rule,
  index,
  total,
  outcome,
  onChange,
  onMove,
  onDelete,
}: AssertionCardProps) {
  const meta = ASSERTION_META[rule.type] ?? { label: rule.type, description: '' };
  const opOptions = OPERATOR_OPTIONS[rule.type];
  const [expanded, setExpanded] = useState(true);

  const ruleSummary =
    rule.type === 'regex'
      ? rule.pattern || 'Pattern not set'
      : rule.type === 'jsonpath'
      ? `${rule.expr || 'Expression not set'} ${
          rule.operator ?? 'equals'
        } ${rule.expect === undefined ? 'Expected value not set' : String(rule.expect)}`
      : rule.type === 'header'
      ? `${rule.target?.replace(/^header\./, '') || 'Header'} ${rule.operator ?? 'exists'}${
          rule.expect === undefined ? '' : ` ${String(rule.expect)}`
        }`
      : rule.type === 'rhai'
      ? rule.expr || 'Expression not set'
      : rule.type === 'json_schema'
      ? 'Schema validation'
      : rule.operator === 'exists'
      ? `${rule.target ?? meta.label} exists`
      : `${rule.operator ?? 'equals'} ${
          rule.expect === undefined ? 'Expected value not set' : String(rule.expect)
        }`;

  let regexErr: string | null = null;
  if (rule.type === 'regex' && rule.pattern) {
    try {
      new RegExp(rule.pattern);
    } catch (e) {
      regexErr = e instanceof Error ? e.message : String(e);
    }
  }

  return (
    <div
      className="space-y-2 border p-2.5"
      style={{
        background: 'var(--surface-1)',
        borderColor: regexErr
          ? 'var(--fail)'
          : outcome
          ? outcome.passed
            ? 'var(--pass)'
            : 'var(--fail)'
          : 'var(--border)',
        borderRadius: 'var(--radius-control)',
      }}
    >
      {/* Card Header */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setExpanded((value) => !value)}
          aria-expanded={expanded}
          aria-controls={`vk-assertion-fields-${index}`}
          className="vk-inspector-toggle flex min-w-0 flex-1 items-center gap-1.5 text-left"
        >
          <ChevronDown
            className={`h-3.5 w-3.5 shrink-0 transition-transform ${
              expanded ? '' : '-rotate-90'
            }`}
            style={{ color: 'var(--text-faint)' }}
          />
          <GripVertical className="h-3.5 w-3.5" style={{ color: 'var(--text-faint)' }} />
          <span className="shrink-0 text-[12px] font-semibold" style={{ color: 'var(--text)' }}>
            {meta.label}
          </span>
          <span
            className="vk-inspector-section-meta truncate"
            title={ruleSummary}
          >
            {ruleSummary}
          </span>
        </button>

        <div className="flex items-center gap-0.5">
          <button
            type="button"
            disabled={index === 0}
            onClick={() => onMove(-1)}
            aria-label="Move assertion up"
            className="inline-flex h-6 w-6 items-center justify-center disabled:opacity-30"
            style={{ color: 'var(--text-muted)' }}
          >
            <ArrowUp className="h-3 w-3" />
          </button>
          <button
            type="button"
            disabled={index === total - 1}
            onClick={() => onMove(1)}
            aria-label="Move assertion down"
            className="inline-flex h-6 w-6 items-center justify-center disabled:opacity-30"
            style={{ color: 'var(--text-muted)' }}
          >
            <ArrowDown className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={onDelete}
            aria-label={`Remove ${meta.label} assertion`}
            className="inline-flex h-6 w-6 items-center justify-center"
            style={{ color: 'var(--text-muted)' }}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div
        id={`vk-assertion-fields-${index}`}
        className="space-y-2"
        hidden={!expanded}
      >
      {/* Type-specific Fields */}
      {rule.type === 'jsonpath' && (
        <input
          type="text"
          value={rule.expr ?? ''}
          onChange={(e) => onChange({ expr: e.target.value })}
          placeholder="$.data.id"
          aria-label="JSONPath expression"
          className="w-full border px-2 font-mono text-[12px]"
          style={{
            height: 'var(--control-h-sm)',
            background: 'var(--surface-2)',
            borderColor: 'var(--border)',
            color: 'var(--text)',
            borderRadius: 'var(--radius-control)',
          }}
        />
      )}

      {rule.type === 'header' && (
        <input
          type="text"
          value={(rule.target ?? '').replace(/^header\./, '')}
          onChange={(e) => onChange({ target: `header.${e.target.value}` })}
          placeholder="content-type"
          aria-label="Header name"
          className="w-full border px-2 font-mono text-[12px]"
          style={{
            height: 'var(--control-h-sm)',
            background: 'var(--surface-2)',
            borderColor: 'var(--border)',
            color: 'var(--text)',
            borderRadius: 'var(--radius-control)',
          }}
        />
      )}

      <div className={opOptions ? 'grid grid-cols-2 gap-1.5' : ''}>
        {opOptions && (
          <CustomSelect
            compact
            value={rule.operator ?? opOptions[0].value}
            options={opOptions}
            onChange={(val) => onChange({ operator: val })}
            ariaLabel="Assertion operator"
          />
        )}

        {rule.type === 'regex' ? (
          <input
            type="text"
            value={rule.pattern ?? ''}
            onChange={(e) => onChange({ pattern: e.target.value })}
            placeholder='"status"\s*:\s*"ok"'
            aria-label="Regex pattern"
            className="w-full border px-2 font-mono text-[12px]"
            style={{
              height: 'var(--control-h-sm)',
              background: 'var(--surface-2)',
              borderColor: regexErr ? 'var(--fail)' : 'var(--border)',
              color: 'var(--text)',
              borderRadius: 'var(--radius-control)',
            }}
          />
        ) : rule.type === 'rhai' ? (
          <input
            type="text"
            value={rule.expr ?? ''}
            onChange={(e) => onChange({ expr: e.target.value })}
            placeholder="status == 200 && json.ok == true"
            aria-label="Rhai expression"
            className="w-full border px-2 font-mono text-[12px]"
            style={{
              height: 'var(--control-h-sm)',
              background: 'var(--surface-2)',
              borderColor: 'var(--border)',
              color: 'var(--text)',
              borderRadius: 'var(--radius-control)',
            }}
          />
        ) : rule.type === 'json_schema' ? (
          <textarea
            rows={4}
            value={
              typeof rule.expect === 'string'
                ? rule.expect
                : JSON.stringify(rule.expect ?? { type: 'object' }, null, 2)
            }
            onChange={(e) => {
              try {
                onChange({ expect: JSON.parse(e.target.value) });
              } catch {
                onChange({ expect: e.target.value });
              }
            }}
            aria-label="JSON Schema"
            spellCheck={false}
            className="vk-mono w-full border p-2 text-[11px]"
            style={{
              background: 'var(--surface-2)',
              borderColor: 'var(--border)',
              color: 'var(--text)',
              borderRadius: 'var(--radius-control)',
            }}
          />
        ) : rule.operator === 'exists' ? null : (
          <input
            type="text"
            value={rule.expect !== undefined ? String(rule.expect) : ''}
            onChange={(e) => {
              const raw = e.target.value;
              const num = Number(raw);
              const numericType =
                rule.type === 'status_code' ||
                rule.type === 'latency_ms' ||
                rule.type === 'exit_code';
              onChange({
                expect: numericType && raw !== '' && !Number.isNaN(num) ? num : raw,
              });
            }}
            placeholder={
              rule.type === 'status_code'
                ? '200'
                : rule.type === 'exit_code'
                ? '0'
                : 'Expected value'
            }
            aria-label="Expected value"
            className="w-full border px-2 font-mono text-[12px] tabular-nums"
            style={{
              height: 'var(--control-h-sm)',
              background: 'var(--surface-2)',
              borderColor: 'var(--border)',
              color: 'var(--text)',
              borderRadius: 'var(--radius-control)',
            }}
          />
        )}
      </div>

      {regexErr && (
        <div className="text-[11px]" style={{ color: 'var(--fail-strong)' }}>
          Invalid regex: {regexErr}
        </div>
      )}

      {/* Post-run inline outcome */}
      {outcome && (
        <div
          className="flex items-center justify-between gap-2 px-2 py-1 text-[11px]"
          style={{
            background: outcome.passed ? 'var(--pass-soft)' : 'var(--fail-soft)',
            color: outcome.passed ? 'var(--pass-strong)' : 'var(--fail-strong)',
            borderRadius: 'var(--radius-chip)',
          }}
        >
          <span className="inline-flex items-center gap-1 font-medium">
            {outcome.passed ? (
              <StatusGlyph status="passed" className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <StatusGlyph status="failed" className="h-3.5 w-3.5 shrink-0" />
            )}
            <span>{outcome.passed ? 'Passed' : 'Failed'}</span>
          </span>
          <span className="truncate font-mono text-[11px]" title={outcome.actual}>
            Actual: {outcome.actual}
          </span>
        </div>
      )}
      </div>
    </div>
  );
}
