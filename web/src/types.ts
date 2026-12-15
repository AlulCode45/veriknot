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
  teardown?: boolean;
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
  extra?: Record<string, unknown>;
  console_errors?: string[];
  failed_requests?: string[];
}

export interface NodeExecutionResult {
  node_id: string;
  node_type: string;
  status: RunStatus;
  teardown?: boolean;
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
  trace_id?: string | null;
}

export interface RunNodeDiff {
  node_id: string;
  node_type: string;
  failed_status: RunStatus;
  passed_status?: RunStatus | null;
  failed_status_code?: number | null;
  passed_status_code?: number | null;
  failed_latency_ms: number;
  passed_latency_ms?: number | null;
  latency_delta_ms?: number | null;
  failed_headers: Record<string, string>;
  passed_headers: Record<string, string>;
  failed_body: string;
  passed_body: string;
}

export interface RunDiffResponse {
  run_id: string;
  flow_id: string;
  status: RunStatus;
  has_last_pass: boolean;
  last_pass_run_id?: string | null;
  last_pass_started_at?: string | null;
  nodes: RunNodeDiff[];
}

export interface StoredHeartbeat {
  id: string;
  name: string;
  token: string;
  expected_interval_secs: number;
  grace_period_secs: number;
  last_ping_at?: string | null;
  status: 'PENDING' | 'UP' | 'DOWN' | string;
  notify_channels: string[];
  created_at: string;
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

export interface FlowMetrics {
  flow_id: string;
  window_hours: number;
  total_runs: number;
  passed_runs: number;
  failed_runs: number;
  uptime_pct: number | null;
  p50_ms: number | null;
  p95_ms: number | null;
  avg_ms: number | null;
}

export type RunEvent =
  | {
      type: 'run_started';
      run_id: string;
      flow_id: string;
      total_nodes: number;
      started_at: string;
    }
  | {
      type: 'node_started';
      run_id: string;
      node_id: string;
      node_type: string;
      index: number;
      total_nodes: number;
    }
  | {
      type: 'node_finished';
      run_id: string;
      result: NodeExecutionResult;
    }
  | {
      type: 'run_finished';
      result: FlowRunResult;
    };

export interface FlowTemplate {
  id: string;
  name: string;
  category: string;
  description: string;
  tags: string[];
  dsl_yaml: string;
}

export interface StatusHistoryTick {
  run_id: string;
  status: string;
  duration_ms: number;
  started_at: string;
}

export interface FlowStatusEntry {
  flow_id: string;
  name: string;
  description?: string | null;
  cron_expr?: string | null;
  enabled: boolean;
  current_status: 'operational' | 'degraded' | 'outage' | 'unknown' | string;
  in_maintenance?: boolean;
  uptime_pct: number | null;
  p95_ms: number | null;
  last_run_at?: string | null;
  recent_runs: StatusHistoryTick[];
}

export interface StatusPageConfig {
  title: string;
  description: string;
  logo_url?: string | null;
  show_incidents: boolean;
}

export interface ObservabilityConfig {
  trace_url_template?: string | null;
}

export interface StoredIncidentUpdate {
  id: string;
  incident_id: string;
  status: 'investigating' | 'identified' | 'monitoring' | 'resolved' | string;
  message: string;
  created_at: string;
}

export interface StoredIncident {
  id: string;
  flow_id: string;
  flow_name?: string | null;
  title: string;
  status: 'investigating' | 'identified' | 'monitoring' | 'resolved' | string;
  severity: 'minor' | 'major' | 'critical' | string;
  started_at: string;
  resolved_at?: string | null;
  updated_at: string;
  updates: StoredIncidentUpdate[];
}

export interface StoredFlowVersion {
  id: string;
  flow_id: string;
  version_number: number;
  dsl_yaml: string;
  change_note?: string | null;
  created_at: string;
}

export interface StoredAuditLog {
  id: string;
  action: string;
  resource_type: string;
  resource_id: string;
  actor: string;
  details_json?: Record<string, unknown> | null;
  created_at: string;
}

export interface PublicStatusSummary {
  overall_status: 'operational' | 'degraded' | 'outage' | 'unknown' | string;
  window_hours: number;
  generated_at: string;
  branding?: StatusPageConfig;
  incidents?: StoredIncident[];
  flows: FlowStatusEntry[];
}

export interface ImportFlowResponse {
  dsl_yaml: string;
  flow: FlowSpec;
}

export interface AuthStatus {
  auth_required: boolean;
  authenticated: boolean;
}

export interface StoredMaintenanceWindow {
  id: string;
  name: string;
  flow_id?: string | null;
  starts_at: string;
  ends_at: string;
  reason?: string | null;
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
