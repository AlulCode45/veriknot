import type { FlowRunResult, StoredFlow, StoredRunSummary } from './types';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const resp = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });
  if (!resp.ok) {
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
  runFlow: (id: string) =>
    requestJson<FlowRunResult>(`/api/v1/flows/${encodeURIComponent(id)}/run`, {
      method: 'POST',
    }),
  listRuns: (id: string, limit = 20) =>
    requestJson<StoredRunSummary[]>(`/api/v1/flows/${encodeURIComponent(id)}/runs?limit=${limit}`),
  getRun: (runId: string) =>
    requestJson<FlowRunResult>(`/api/v1/runs/${encodeURIComponent(runId)}`),
};
