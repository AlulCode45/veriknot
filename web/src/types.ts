export type AaaRole = 'arrange' | 'act' | 'assert' | 'arrange_act' | 'act_assert';

export type RunStatus = 'PASSED' | 'FAILED' | 'SKIPPED' | 'ERROR';

export interface NodePosition {
  x: number;
  y: number;
}

export interface AssertionRule {
  id?: string;
  type: string;
  target?: string;
  operator?: string;
  expect?: unknown;
  pattern?: string;
  expr?: string;
}

export interface ExtractRule {
  type: string;
  expr: string;
}

export interface NodeSpec {
  id: string;
  name?: string;
  type: string;
  aaa_role?: AaaRole;
  position: NodePosition;
  config: Record<string, unknown>;
  extract?: Record<string, ExtractRule>;
  assertions?: AssertionRule[];
}

export interface EdgeSpec {
  id?: string;
  from: string;
  source_port: string;
  to: string;
}

export interface ScheduleSpec {
  cron: string;
  timezone?: string;
  overlap_policy?: string;
}

export interface RetryPolicy {
  max_retries?: number;
  backoff_ms?: number;
  backoff_multiplier?: number;
}

export interface FlowSpec {
  schema_version: number;
  id: string;
  name: string;
  description?: string;
  schedule?: ScheduleSpec;
  retry_policy?: RetryPolicy;
  nodes: NodeSpec[];
  edges: EdgeSpec[];
}

export interface StoredFlow {
  id: string;
  name: string;
  description?: string;
  dsl_yaml: string;
  cron_expr?: string;
  overlap_policy: string;
  enabled: boolean;
  created_at: string;
  updated_at: string;
}

export interface StoredRunSummary {
  id: string;
  flow_id: string;
  trigger_type: string;
  status: RunStatus;
  duration_ms: number;
  started_at: string;
  finished_at: string;
}

export interface AssertionOutcome {
  rule_id?: string;
  assertion_type: string;
  target: string;
  passed: boolean;
  expected: string;
  actual: string;
  message: string;
}

export interface NodeOutput {
  status_code?: number;
  exit_code?: number;
  stdout?: string;
  stderr?: string;
  latency_ms: number;
  headers: Record<string, string>;
  body: string;
  truncated: boolean;
  request_url?: string;
  request_method?: string;
  request_headers: Record<string, string>;
}

export interface NodeExecutionResult {
  node_id: string;
  node_type: string;
  status: RunStatus;
  duration_ms: number;
  attempts: number;
  output?: NodeOutput;
  extracted: Record<string, string>;
  assertions: AssertionOutcome[];
  error?: string;
}

export interface FlowRunResult {
  run_id: string;
  flow_id: string;
  status: RunStatus;
  duration_ms: number;
  started_at: string;
  finished_at: string;
  nodes: NodeExecutionResult[];
}

export interface StoredEnvironment {
  name: string;
  variables: Record<string, string>;
  secret_keys: string[];
  is_default: boolean;
  updated_at: string;
}

export interface StoredAlertChannel {
  id: string;
  name: string;
  channel_type: string;
  config_json: Record<string, unknown>;
  enabled: boolean;
  created_at: string;
}

export interface StoredAlertRule {
  id: string;
  flow_id: string;
  channel_id: string;
  consecutive_failures_threshold: number;
  consecutive_failures_count: number;
  last_state: string;
  enabled: boolean;
}
