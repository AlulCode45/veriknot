import {
  Braces,
  Clock,
  FlaskConical,
  Globe,
  Globe2,
  Lock,
  Monitor,
  Plug,
  Radio,
  ShieldCheck,
  SlidersHorizontal,
  Terminal,
  Workflow,
  type LucideIcon,
} from 'lucide-react';
import type { AaaRole, NodeSpec } from '../types';

export interface NodeTypeMeta {
  type:
    | 'arrange'
    | 'http_act'
    | 'cli_act'
    | 'adapter_act'
    | 'graphql_act'
    | 'ws_act'
    | 'browser_act'
    | 'tcp_act'
    | 'dns_act'
    | 'tls_act'
    | 'delay'
    | 'subflow'
    | 'assert';
  label: string;
  shortDescription: string;
  group: 'Arrange' | 'Request' | 'Assert';
  defaultRole: AaaRole;
  Icon: LucideIcon;
  usesAccentTile: boolean;
}

export const NODE_CATALOG: NodeTypeMeta[] = [
  {
    type: 'arrange',
    label: 'Arrange',
    shortDescription: 'Define variables and test inputs before requests run',
    group: 'Arrange',
    defaultRole: 'arrange',
    Icon: SlidersHorizontal,
    usesAccentTile: false,
  },
  {
    type: 'delay',
    label: 'Delay',
    shortDescription: 'Pause flow execution for a configured number of milliseconds',
    group: 'Arrange',
    defaultRole: 'arrange',
    Icon: Clock,
    usesAccentTile: false,
  },
  {
    type: 'subflow',
    label: 'Subflow',
    shortDescription: 'Invoke another saved flow and reuse its extracted variables',
    group: 'Request',
    defaultRole: 'act_assert',
    Icon: Workflow,
    usesAccentTile: true,
  },
  {
    type: 'http_act',
    label: 'HTTP Request',
    shortDescription: 'Call an HTTP/REST endpoint with optional inline assertions',
    group: 'Request',
    defaultRole: 'act_assert',
    Icon: Globe,
    usesAccentTile: true,
  },
  {
    type: 'cli_act',
    label: 'CLI Command',
    shortDescription: 'Execute a local command or script and inspect exit code & stdout',
    group: 'Request',
    defaultRole: 'act_assert',
    Icon: Terminal,
    usesAccentTile: true,
  },
  {
    type: 'adapter_act',
    label: 'Test Adapter',
    shortDescription: 'Run Pytest, Jest, Vitest, Pest, Go test, or JUnit suites',
    group: 'Request',
    defaultRole: 'act_assert',
    Icon: FlaskConical,
    usesAccentTile: true,
  },
  {
    type: 'graphql_act',
    label: 'GraphQL Request',
    shortDescription: 'Send a GraphQL query or mutation with variables and error checks',
    group: 'Request',
    defaultRole: 'act_assert',
    Icon: Braces,
    usesAccentTile: true,
  },
  {
    type: 'ws_act',
    label: 'WebSocket',
    shortDescription: 'Connect via WS/WSS, send messages, and assert received frames',
    group: 'Request',
    defaultRole: 'act_assert',
    Icon: Radio,
    usesAccentTile: true,
  },
  {
    type: 'browser_act',
    label: 'Browser E2E',
    shortDescription: 'Run headless Chromium steps via CDP and capture screenshots',
    group: 'Request',
    defaultRole: 'act_assert',
    Icon: Monitor,
    usesAccentTile: true,
  },
  {
    type: 'tcp_act',
    label: 'TCP Port',
    shortDescription: 'Check TCP port reachability and optional banner response',
    group: 'Request',
    defaultRole: 'act_assert',
    Icon: Plug,
    usesAccentTile: true,
  },
  {
    type: 'dns_act',
    label: 'DNS Lookup',
    shortDescription: 'Resolve A/AAAA DNS records and verify expected IP address',
    group: 'Request',
    defaultRole: 'act_assert',
    Icon: Globe2,
    usesAccentTile: true,
  },
  {
    type: 'tls_act',
    label: 'TLS Certificate',
    shortDescription: 'Inspect TLS handshake and assert certificate days remaining',
    group: 'Request',
    defaultRole: 'act_assert',
    Icon: Lock,
    usesAccentTile: true,
  },
  {
    type: 'assert',
    label: 'Assert',
    shortDescription: 'Validate response status, JSONPath, regex, headers, or latency',
    group: 'Assert',
    defaultRole: 'assert',
    Icon: ShieldCheck,
    usesAccentTile: false,
  },
];

export function getNodeTypeLabel(nodeType: string, role?: AaaRole): string {
  if (nodeType === 'http_act' && role === 'act_assert') {
    return 'HTTP Request + Assert';
  }
  switch (nodeType) {
    case 'arrange':
      return 'Arrange';
    case 'http_act':
      return 'HTTP Request';
    case 'cli_act':
      return 'CLI Command';
    case 'adapter_act':
      return 'Test Adapter';
    case 'graphql_act':
      return 'GraphQL Request';
    case 'ws_act':
      return 'WebSocket';
    case 'browser_act':
      return 'Browser E2E';
    case 'tcp_act':
      return 'TCP Port';
    case 'dns_act':
      return 'DNS Lookup';
    case 'tls_act':
      return 'TLS Certificate';
    case 'delay':
      return 'Delay';
    case 'subflow':
      return 'Subflow';
    case 'assert':
      return 'Assert';
    default:
      return 'Step';
  }
}

export function getAaaRoleLabel(role?: AaaRole): string {
  switch (role) {
    case 'arrange':
      return 'Arrange';
    case 'act':
      return 'Act';
    case 'assert':
      return 'Assert';
    case 'arrange_act':
      return 'Arrange + Request';
    case 'act_assert':
      return 'HTTP Request + Assert';
    default:
      return 'Request';
  }
}

export function getNodeMeta(node: Pick<NodeSpec, 'type'>): NodeTypeMeta {
  return NODE_CATALOG.find((item) => item.type === node.type) ?? NODE_CATALOG[1];
}

export const ASSERTION_META: Record<
  string,
  { label: string; description: string; defaultOperator?: string; defaultExpect?: unknown }
> = {
  status_code: {
    label: 'Status code',
    description: 'Check HTTP response status (200, 2xx, or list)',
    defaultExpect: 200,
  },
  latency_ms: {
    label: 'Latency (ms)',
    description: 'Ensure response time stays within SLA',
    defaultOperator: 'lt',
    defaultExpect: 500,
  },
  jsonpath: {
    label: 'JSONPath',
    description: 'Inspect a JSON field by path (e.g. $.data.id)',
    defaultOperator: 'exists',
    defaultExpect: '',
  },
  regex: {
    label: 'Regex match',
    description: 'Match response body against a regular expression',
  },
  contains: {
    label: 'Contains text',
    description: 'Verify body or header includes a substring',
    defaultExpect: '',
  },
  exact: {
    label: 'Exact match',
    description: 'Require exact equality with expected value',
    defaultExpect: '',
  },
  header: {
    label: 'Response header',
    description: 'Validate a response header value or presence',
    defaultOperator: 'contains',
    defaultExpect: 'application/json',
  },
  exit_code: {
    label: 'Exit code',
    description: 'Check CLI process exit code (e.g. 0)',
    defaultExpect: 0,
  },
  json_schema: {
    label: 'JSON Schema',
    description: 'Validate JSON output against a JSON Schema contract',
    defaultExpect: { type: 'object' },
  },
  rhai: {
    label: 'Rhai script',
    description: 'Sandboxed custom expression (e.g. status == 200 && json.ok)',
  },
};
