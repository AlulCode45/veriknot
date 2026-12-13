import type {
  AuthStatus,
  FlowMetrics,
  FlowRunResult,
  FlowTemplate,
  ImportFlowResponse,
  NodeExecutionResult,
  NodeOutput,
  ObservabilityConfig,
  PublicStatusSummary,
  RunDiffResponse,
  RunEvent,
  StatusPageConfig,
  StoredAlertChannel,
  StoredAlertRule,
  StoredAuditLog,
  StoredEnvironment,
  StoredFlow,
  StoredFlowVersion,
  StoredHeartbeat,
  StoredIncident,
  StoredMaintenanceWindow,
  StoredRunSummary,
} from './types';

/** Fired on any 401 response so the app can show the login screen. */
export const UNAUTHORIZED_EVENT = 'veriknot:unauthorized';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const resp = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });
  if (!resp.ok) {
    if (resp.status === 401) {
      window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
    }
    const body = await resp.text();
    throw new Error(body || `HTTP ${resp.status}`);
  }
  return resp.json() as Promise<T>;
}

export const api = {
  listFlows: () => requestJson<StoredFlow[]>('/api/v1/flows'),
  saveFlow: (dsl_yaml: string, enabled = true) =>
    requestJson<StoredFlow>('/api/v1/flows', {
      method: 'POST',
      body: JSON.stringify({ dsl_yaml, enabled }),
    }),
  deleteFlow: (id: string) =>
    requestJson<{ deleted: boolean }>(`/api/v1/flows/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  runFlow: (
    id: string,
    dslYamlOrOpts?:
      | string
      | {
          dsl_yaml?: string;
          pinned_outputs?: Record<string, NodeOutput>;
          up_to_node?: string;
        }
  ) =>
    requestJson<FlowRunResult>(`/api/v1/flows/${encodeURIComponent(id)}/run`, {
      method: 'POST',
      body:
        typeof dslYamlOrOpts === 'string'
          ? JSON.stringify({ dsl_yaml: dslYamlOrOpts })
          : dslYamlOrOpts
            ? JSON.stringify(dslYamlOrOpts)
            : undefined,
    }),
  listRuns: (id: string, limit = 20) =>
    requestJson<StoredRunSummary[]>(`/api/v1/flows/${encodeURIComponent(id)}/runs?limit=${limit}`),
  getRun: (runId: string) =>
    requestJson<FlowRunResult>(`/api/v1/runs/${encodeURIComponent(runId)}`),
  getRunDiffLastPass: (runId: string) =>
    requestJson<RunDiffResponse>(`/api/v1/runs/${encodeURIComponent(runId)}/diff-last-pass`),

  listEnvironments: () => requestJson<StoredEnvironment[]>('/api/v1/environments'),
  saveEnvironment: (payload: {
    name: string;
    variables: Record<string, string>;
    secrets_patch: Record<string, string | null>;
    is_default: boolean;
  }) =>
    requestJson<StoredEnvironment>('/api/v1/environments', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteEnvironment: (name: string) =>
    requestJson<{ deleted: boolean }>(`/api/v1/environments/${encodeURIComponent(name)}`, {
      method: 'DELETE',
    }),

  listAlertChannels: () => requestJson<StoredAlertChannel[]>('/api/v1/alerts/channels'),
  saveAlertChannel: (payload: {
    id: string;
    name: string;
    channel_type: string;
    config_json: Record<string, unknown>;
    enabled: boolean;
  }) =>
    requestJson<{ ok: boolean; id: string }>('/api/v1/alerts/channels', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteAlertChannel: (id: string) =>
    requestJson<{ deleted: boolean }>(`/api/v1/alerts/channels/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  listAlertRules: () => requestJson<StoredAlertRule[]>('/api/v1/alerts/rules'),
  saveAlertRule: (payload: {
    id: string;
    flow_id: string;
    channel_id: string;
    consecutive_failures_threshold: number;
    enabled: boolean;
  }) =>
    requestJson<{ ok: boolean; id: string }>('/api/v1/alerts/rules', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteAlertRule: (id: string) =>
    requestJson<{ deleted: boolean }>(`/api/v1/alerts/rules/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  listMaintenanceWindows: () => requestJson<StoredMaintenanceWindow[]>('/api/v1/maintenance'),
  saveMaintenanceWindow: (payload: {
    id: string;
    name: string;
    flow_id?: string | null;
    starts_at: string;
    ends_at: string;
    reason?: string | null;
    enabled: boolean;
  }) =>
    requestJson<{ ok: boolean; id: string }>('/api/v1/maintenance', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteMaintenanceWindow: (id: string) =>
    requestJson<{ deleted: boolean }>(`/api/v1/maintenance/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  getMetrics: (flowId: string, hours = 24) =>
    requestJson<FlowMetrics>(`/api/v1/flows/${encodeURIComponent(flowId)}/metrics?hours=${hours}`),
  runSingleNode: (flowId: string, nodeId: string, dslYaml?: string) =>
    requestJson<NodeExecutionResult>(
      `/api/v1/flows/${encodeURIComponent(flowId)}/nodes/${encodeURIComponent(nodeId)}/run`,
      {
        method: 'POST',
        body: JSON.stringify(dslYaml ? { dsl_yaml: dslYaml } : {}),
      }
    ),
  listFlowVersions: (flowId: string, limit = 50) =>
    requestJson<StoredFlowVersion[]>(
      `/api/v1/flows/${encodeURIComponent(flowId)}/versions?limit=${limit}`
    ),
  restoreFlowVersion: (flowId: string, versionId: string) =>
    requestJson<StoredFlow>(
      `/api/v1/flows/${encodeURIComponent(flowId)}/versions/${encodeURIComponent(versionId)}/restore`,
      { method: 'POST' }
    ),
  listIncidents: (includeResolved = true, limit = 50) =>
    requestJson<StoredIncident[]>(
      `/api/v1/incidents?include_resolved=${includeResolved}&limit=${limit}`
    ),
  createIncident: (payload: {
    flow_id: string;
    title: string;
    severity: string;
    message: string;
  }) =>
    requestJson<StoredIncident>('/api/v1/incidents', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  addIncidentUpdate: (incidentId: string, status: string, message: string) =>
    requestJson<StoredIncident>(`/api/v1/incidents/${encodeURIComponent(incidentId)}/updates`, {
      method: 'POST',
      body: JSON.stringify({ status, message }),
    }),
  deleteIncident: (incidentId: string) =>
    requestJson<{ deleted: boolean }>(`/api/v1/incidents/${encodeURIComponent(incidentId)}`, {
      method: 'DELETE',
    }),
  getStatusPageConfig: () => requestJson<StatusPageConfig>('/api/v1/status/config'),
  saveStatusPageConfig: (cfg: StatusPageConfig) =>
    requestJson<StatusPageConfig>('/api/v1/status/config', {
      method: 'POST',
      body: JSON.stringify(cfg),
    }),
  getObservabilityConfig: () => requestJson<ObservabilityConfig>('/api/v1/observability/config'),
  saveObservabilityConfig: (cfg: ObservabilityConfig) =>
    requestJson<ObservabilityConfig>('/api/v1/observability/config', {
      method: 'POST',
      body: JSON.stringify(cfg),
    }),
  listAuditLogs: (limit = 100, resourceType?: string) => {
    const qs = new URLSearchParams({ limit: String(limit) });
    if (resourceType) qs.set('resource_type', resourceType);
    return requestJson<StoredAuditLog[]>(`/api/v1/audit?${qs.toString()}`);
  },
  getPublicStatus: (hours = 24) =>
    requestJson<PublicStatusSummary>(`/api/v1/status?hours=${hours}`),
  authStatus: () => requestJson<AuthStatus>('/api/v1/auth/status'),
  login: (token: string) =>
    requestJson<{ ok: boolean }>('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({ token }),
    }),
  logout: () => requestJson<{ ok: boolean }>('/api/v1/auth/logout', { method: 'POST' }),
  importFlow: (format: 'curl' | 'openapi', content: string) =>
    requestJson<ImportFlowResponse>('/api/v1/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ format, content }),
    }),
  listTemplates: () => requestJson<FlowTemplate[]>('/api/v1/templates'),
  streamFlowRun: (
    flowId: string,
    handlers: {
      onEvent: (event: RunEvent) => void;
      onError: (message: string) => void;
      onDone: () => void;
    }
  ): (() => void) => {
    const es = new EventSource(`/api/v1/flows/${encodeURIComponent(flowId)}/run/stream`);
    let finished = false;

    es.onmessage = (msg) => {
      try {
        const parsed = JSON.parse(msg.data) as RunEvent;
        handlers.onEvent(parsed);
        if (parsed.type === 'run_finished') {
          finished = true;
          es.close();
          handlers.onDone();
        }
      } catch (err) {
        handlers.onError(String(err));
      }
    };

    es.addEventListener('run_error', (evt) => {
      finished = true;
      es.close();
      try {
        const data = JSON.parse((evt as MessageEvent).data) as { message?: string };
        handlers.onError(data.message ?? 'Run stream failed');
      } catch {
        handlers.onError('Run stream failed');
      }
    });

    es.onerror = () => {
      if (!finished) {
        finished = true;
        es.close();
        handlers.onError('Stream connection lost');
      }
    };

    return () => {
      if (!finished) {
        finished = true;
        es.close();
      }
    };
  },

  listHeartbeats: () => requestJson<StoredHeartbeat[]>('/api/v1/heartbeats'),

  createHeartbeat: (payload: {
    name: string;
    expected_interval_secs: number;
    grace_period_secs: number;
    notify_channels: string[];
  }) =>
    requestJson<StoredHeartbeat>('/api/v1/heartbeats', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteHeartbeat: (id: string) =>
    requestJson<void>(`/api/v1/heartbeats/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};
