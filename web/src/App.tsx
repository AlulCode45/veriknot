import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  addEdge,
  useEdgesState,
  useNodesState,
  type Connection,
  type Edge,
  type Node,
} from '@xyflow/react';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Code2,
  GitBranch,
  Play,
  Plus,
  Save,
  XCircle,
} from 'lucide-react';
import { api } from './api';
import {
  dumpFlowYaml,
  flowSpecToGraph,
  graphToFlowSpec,
  parseFlowYaml,
  type FlowNodeData,
} from './flowSync';
import type { FlowRunResult, FlowSpec, NodeSpec, RunStatus, StoredFlow, StoredRunSummary } from './types';

const NEW_FLOW_TEMPLATE = `schema_version: 1
id: new-http-flow
name: "New HTTP Flow"
schedule:
  cron: "*/1 * * * *"
  overlap_policy: skip_if_running
nodes:
  - id: check_api
    type: http_act
    aaa_role: act_assert
    position: { x: 140, y: 140 }
    config:
      method: GET
      url: "https://httpbin.org/status/200"
    assertions:
      - type: status_code
        expect: 200
edges: []
`;

export default function App() {
  const [flows, setFlows] = useState<StoredFlow[]>([]);
  const [selectedFlowId, setSelectedFlowId] = useState<string | null>(null);
  const [yamlText, setYamlText] = useState<string>(NEW_FLOW_TEMPLATE);
  const [viewMode, setViewMode] = useState<'visual' | 'yaml'>('visual');
  const [rightTab, setRightTab] = useState<'inspector' | 'runs'>('inspector');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  const [runs, setRuns] = useState<StoredRunSummary[]>([]);
  const [activeRun, setActiveRun] = useState<FlowRunResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [nodes, setNodes, onNodesChange] = useNodesState<Node<FlowNodeData>>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);

  const parsedSpec = useMemo<FlowSpec | null>(() => {
    try {
      return parseFlowYaml(yamlText);
    } catch {
      return null;
    }
  }, [yamlText]);

  const statusByNode = useMemo(() => {
    const map: Record<string, RunStatus> = {};
    if (activeRun) {
      for (const n of activeRun.nodes) {
        map[n.node_id] = n.status;
      }
    }
    return map;
  }, [activeRun]);

  useEffect(() => {
    if (!parsedSpec) return;
    const g = flowSpecToGraph(parsedSpec, statusByNode);
    setNodes(g.nodes);
    setEdges(g.edges);
  }, [parsedSpec, statusByNode, setNodes, setEdges]);

  const loadFlows = useCallback(async (selectId?: string) => {
    try {
      const list = await api.listFlows();
      setFlows(list);
      const target = list.find((f) => f.id === (selectId ?? selectedFlowId)) ?? list[0];
      if (target) {
        setSelectedFlowId(target.id);
        setYamlText(target.dsl_yaml);
      }
    } catch (err) {
      setBanner({ type: 'err', text: `Failed to load flows: ${String(err)}` });
    }
  }, [selectedFlowId]);

  useEffect(() => {
    void loadFlows();
  }, [loadFlows]);

  useEffect(() => {
    if (!selectedFlowId) return;
    api.listRuns(selectedFlowId, 15).then(setRuns).catch(() => setRuns([]));
  }, [selectedFlowId]);

  const syncGraphIntoYaml = useCallback(
    (nextNodes: Node<FlowNodeData>[], nextEdges: Edge[]) => {
      if (!parsedSpec) return;
      const updated = graphToFlowSpec(parsedSpec, nextNodes, nextEdges);
      setYamlText(dumpFlowYaml(updated));
    },
    [parsedSpec]
  );

  const onConnect = useCallback(
    (params: Connection) => {
      setEdges((eds) => {
        const next = addEdge(
          { ...params, label: 'pass', animated: true, style: { stroke: '#10b981', strokeWidth: 2 } },
          eds
        );
        syncGraphIntoYaml(nodes, next);
        return next;
      });
    },
    [nodes, setEdges, syncGraphIntoYaml]
  );

  const handleSave = async () => {
    setBusy(true);
    setBanner(null);
    try {
      const currentYaml = parsedSpec ? dumpFlowYaml(graphToFlowSpec(parsedSpec, nodes, edges)) : yamlText;
      const saved = await api.saveFlow(currentYaml, true);
      setBanner({ type: 'ok', text: `Saved '${saved.name}' (${saved.id})` });
      await loadFlows(saved.id);
    } catch (err) {
      setBanner({ type: 'err', text: String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleRun = async () => {
    if (!selectedFlowId) return;
    setBusy(true);
    setBanner(null);
    try {
      const res = await api.runFlow(selectedFlowId);
      setActiveRun(res);
      setRightTab('runs');
      setBanner({
        type: res.status === 'PASSED' ? 'ok' : 'err',
        text: `Run ${res.status} in ${res.duration_ms} ms`,
      });
      const updatedRuns = await api.listRuns(selectedFlowId, 15);
      setRuns(updatedRuns);
    } catch (err) {
      setBanner({ type: 'err', text: String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleAddNode = (nodeType: 'arrange' | 'http_act' | 'assert') => {
    if (!parsedSpec) return;
    const id = `${nodeType}_${parsedSpec.nodes.length + 1}`;
    const newNode: NodeSpec = {
      id,
      type: nodeType,
      aaa_role: nodeType === 'arrange' ? 'arrange' : nodeType === 'assert' ? 'assert' : 'act_assert',
      position: { x: 140 + parsedSpec.nodes.length * 160, y: 180 },
      config:
        nodeType === 'http_act'
          ? { method: 'GET', url: 'https://httpbin.org/get' }
          : nodeType === 'arrange'
          ? { vars: { sample: 'value' } }
          : {},
      assertions: nodeType === 'arrange' ? [] : [{ type: 'status_code', expect: 200 }],
    };
    const nextSpec: FlowSpec = { ...parsedSpec, nodes: [...parsedSpec.nodes, newNode] };
    setYamlText(dumpFlowYaml(nextSpec));
    setSelectedNodeId(id);
    setRightTab('inspector');
  };

  const selectedNodeSpec = useMemo(
    () => parsedSpec?.nodes.find((n) => n.id === selectedNodeId) ?? null,
    [parsedSpec, selectedNodeId]
  );

  const updateSelectedHttpConfig = (field: 'method' | 'url', value: string) => {
    if (!parsedSpec || !selectedNodeSpec) return;
    const nextNodes = parsedSpec.nodes.map((n) =>
      n.id === selectedNodeSpec.id
        ? { ...n, config: { ...n.config, [field]: value } }
        : n
    );
    setYamlText(dumpFlowYaml({ ...parsedSpec, nodes: nextNodes }));
  };

  return (
    <div className="flex h-screen flex-col bg-slate-950 text-slate-100">
      {/* Top Bar */}
      <header className="flex items-center justify-between border-b border-slate-800 px-4 py-2.5">
        <div className="flex items-center gap-3">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500 to-emerald-500 text-xs font-bold text-white">
            VK
          </span>
          <div>
            <h1 className="text-sm font-semibold">{parsedSpec?.name ?? 'VeriKnot Studio'}</h1>
            <p className="text-xs text-slate-400">
              {parsedSpec?.schedule?.cron ?? 'manual'} &bull; Hybrid AAA
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setViewMode(viewMode === 'visual' ? 'yaml' : 'visual')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium hover:bg-slate-800"
          >
            {viewMode === 'visual' ? <Code2 className="h-3.5 w-3.5" /> : <GitBranch className="h-3.5 w-3.5" />}
            {viewMode === 'visual' ? 'Code (YAML)' : 'Visual Graph'}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium hover:bg-slate-800 disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            Save
          </button>
          <button
            type="button"
            disabled={busy || !selectedFlowId}
            onClick={handleRun}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" />
            Run Flow
          </button>
        </div>
      </header>

      {banner && (
        <div
          className={`flex items-center gap-2 border-b px-4 py-1.5 text-xs ${
            banner.type === 'ok'
              ? 'border-emerald-800 bg-emerald-950/60 text-emerald-200'
              : 'border-rose-800 bg-rose-950/60 text-rose-200'
          }`}
        >
          {banner.type === 'ok' ? <CheckCircle2 className="h-3.5 w-3.5" /> : <AlertCircle className="h-3.5 w-3.5" />}
          <span>{banner.text}</span>
        </div>
      )}

      <div className="flex flex-1 overflow-hidden">
        {/* Left Sidebar: Flows & Recent Runs */}
        <aside className="flex w-64 flex-col border-r border-slate-800 bg-slate-900/50">
          <div className="flex items-center justify-between border-b border-slate-800 px-3 py-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">Flows</span>
            <button
              type="button"
              onClick={() => {
                setSelectedFlowId(null);
                setActiveRun(null);
                setYamlText(NEW_FLOW_TEMPLATE);
              }}
              className="inline-flex items-center gap-1 rounded bg-slate-800 px-2 py-1 text-xs hover:bg-slate-700"
            >
              <Plus className="h-3 w-3" /> New
            </button>
          </div>
          <div className="flex-1 space-y-1 overflow-y-auto p-2">
            {flows.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => {
                  setSelectedFlowId(f.id);
                  setYamlText(f.dsl_yaml);
                  setActiveRun(null);
                }}
                className={`w-full rounded-lg px-2.5 py-2 text-left text-xs ${
                  selectedFlowId === f.id ? 'bg-indigo-600/20 text-indigo-200 ring-1 ring-indigo-500/50' : 'hover:bg-slate-800'
                }`}
              >
                <div className="font-medium truncate">{f.name}</div>
                <div className="text-[11px] text-slate-400 truncate">{f.cron_expr ?? 'manual'}</div>
              </button>
            ))}
          </div>

          <div className="border-t border-slate-800 p-2">
            <div className="mb-1.5 flex items-center gap-1.5 px-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              <Activity className="h-3 w-3" /> Recent Runs
            </div>
            <div className="max-h-44 space-y-1 overflow-y-auto">
              {runs.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={async () => {
                    const detail = await api.getRun(r.id);
                    setActiveRun(detail);
                    setRightTab('runs');
                  }}
                  className="flex w-full items-center justify-between rounded px-2 py-1 text-left text-[11px] hover:bg-slate-800"
                >
                  <span className={r.status === 'PASSED' ? 'text-emerald-400' : 'text-rose-400'}>
                    {r.status}
                  </span>
                  <span className="text-slate-400">{r.duration_ms} ms</span>
                </button>
              ))}
            </div>
          </div>
        </aside>

        {/* Center Canvas or YAML Editor */}
        <main className="relative flex-1">
          {viewMode === 'visual' ? (
            <>
              <div className="absolute left-3 top-3 z-10 flex gap-1.5">
                <button
                  type="button"
                  onClick={() => handleAddNode('arrange')}
                  className="rounded-md border border-indigo-500/40 bg-indigo-950/90 px-2.5 py-1 text-xs font-medium text-indigo-200 hover:bg-indigo-900"
                >
                  + Arrange
                </button>
                <button
                  type="button"
                  onClick={() => handleAddNode('http_act')}
                  className="rounded-md border border-blue-500/40 bg-slate-900/90 px-2.5 py-1 text-xs font-medium text-blue-200 hover:bg-slate-800"
                >
                  + HTTP Act
                </button>
                <button
                  type="button"
                  onClick={() => handleAddNode('assert')}
                  className="rounded-md border border-emerald-500/40 bg-emerald-950/90 px-2.5 py-1 text-xs font-medium text-emerald-200 hover:bg-emerald-900"
                >
                  + Assert
                </button>
              </div>
              <ReactFlow
                nodes={nodes}
                edges={edges}
                onNodesChange={onNodesChange}
                onEdgesChange={onEdgesChange}
                onNodeDragStop={() => syncGraphIntoYaml(nodes, edges)}
                onNodeClick={(_, node) => {
                  setSelectedNodeId(node.id);
                  setRightTab('inspector');
                }}
                onConnect={onConnect}
                fitView
                colorMode="dark"
              >
                <Background color="#1e293b" gap={20} />
                <Controls />
                <MiniMap nodeColor="#6366f1" maskColor="rgba(2, 6, 23, 0.7)" />
              </ReactFlow>
            </>
          ) : (
            <div className="flex h-full flex-col p-3">
              {!parsedSpec && (
                <div className="mb-2 rounded border border-rose-700 bg-rose-950/70 px-3 py-1.5 text-xs text-rose-200">
                  YAML syntax error — perbaiki sebelum kembali ke Visual Graph.
                </div>
              )}
              <textarea
                value={yamlText}
                onChange={(e) => setYamlText(e.target.value)}
                spellCheck={false}
                className="flex-1 resize-none rounded-lg border border-slate-800 bg-slate-900 p-4 font-mono text-xs leading-relaxed text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
            </div>
          )}
        </main>

        {/* Right Panel: Node Inspector & Run Diff Viewer */}
        <aside className="flex w-96 flex-col border-l border-slate-800 bg-slate-900/50">
          <div className="flex border-b border-slate-800 text-xs font-medium">
            <button
              type="button"
              onClick={() => setRightTab('inspector')}
              className={`flex-1 py-2.5 ${rightTab === 'inspector' ? 'border-b-2 border-indigo-500 text-white' : 'text-slate-400'}`}
            >
              Node Inspector
            </button>
            <button
              type="button"
              onClick={() => setRightTab('runs')}
              className={`flex-1 py-2.5 ${rightTab === 'runs' ? 'border-b-2 border-indigo-500 text-white' : 'text-slate-400'}`}
            >
              Run Result / Diff
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-3 text-xs">
            {rightTab === 'inspector' ? (
              selectedNodeSpec ? (
                <div className="space-y-3">
                  <div>
                    <div className="text-[11px] uppercase text-slate-400">Node ID</div>
                    <div className="font-mono text-sm font-semibold">{selectedNodeSpec.id}</div>
                    <div className="text-[11px] text-indigo-300">
                      {selectedNodeSpec.type} &bull; {selectedNodeSpec.aaa_role ?? 'act'}
                    </div>
                  </div>
                  {selectedNodeSpec.type === 'http_act' && (
                    <div className="space-y-2 border-t border-slate-800 pt-3">
                      <label className="block">
                        <span className="text-[11px] text-slate-400">Method</span>
                        <select
                          value={String(selectedNodeSpec.config?.method ?? 'GET')}
                          onChange={(e) => updateSelectedHttpConfig('method', e.target.value)}
                          className="mt-1 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs"
                        >
                          {['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'].map((m) => (
                            <option key={m} value={m}>{m}</option>
                          ))}
                        </select>
                      </label>
                      <label className="block">
                        <span className="text-[11px] text-slate-400">URL</span>
                        <input
                          type="text"
                          value={String(selectedNodeSpec.config?.url ?? '')}
                          onChange={(e) => updateSelectedHttpConfig('url', e.target.value)}
                          className="mt-1 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1.5 font-mono text-xs"
                        />
                      </label>
                    </div>
                  )}
                  <div className="border-t border-slate-800 pt-3">
                    <div className="mb-1.5 text-[11px] font-semibold uppercase text-slate-400">
                      Assertions ({selectedNodeSpec.assertions?.length ?? 0})
                    </div>
                    <div className="space-y-1.5">
                      {(selectedNodeSpec.assertions ?? []).map((a, idx) => (
                        <div key={idx} className="rounded border border-slate-800 bg-slate-950 p-2 font-mono text-[11px]">
                          <span className="text-indigo-300">{a.type}</span>{' '}
                          {a.expr ?? a.target ?? ''} {a.operator ?? ''}{' '}
                          <span className="text-emerald-300">{String(a.pattern ?? a.expect ?? '')}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                <p className="text-slate-400">Klik node di canvas untuk menginspeksi atau mengeditnya.</p>
              )
            ) : activeRun ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950 p-2.5">
                  <span className={activeRun.status === 'PASSED' ? 'font-semibold text-emerald-400' : 'font-semibold text-rose-400'}>
                    {activeRun.status}
                  </span>
                  <span className="text-slate-400">{activeRun.duration_ms} ms</span>
                </div>
                {activeRun.nodes.map((n) => (
                  <div key={n.node_id} className="space-y-2 rounded-lg border border-slate-800 bg-slate-950 p-2.5">
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-semibold">{n.node_id}</span>
                      <span className={n.status === 'PASSED' ? 'text-emerald-400' : n.status === 'SKIPPED' ? 'text-slate-400' : 'text-rose-400'}>
                        {n.status} ({n.duration_ms} ms)
                      </span>
                    </div>
                    {n.error && <div className="rounded bg-rose-950/60 p-2 text-rose-200">{n.error}</div>}
                    {n.assertions.map((a, idx) => (
                      <div
                        key={idx}
                        className={`rounded border p-2 ${
                          a.passed ? 'border-emerald-900/60 bg-emerald-950/20' : 'border-rose-800 bg-rose-950/40'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 font-medium">
                          {a.passed ? (
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                          ) : (
                            <XCircle className="h-3.5 w-3.5 text-rose-400" />
                          )}
                          <span>{a.assertion_type}: {a.message}</span>
                        </div>
                        {!a.passed && (
                          <div className="mt-1.5 grid grid-cols-2 gap-2 font-mono text-[11px]">
                            <div className="rounded bg-slate-900 p-1.5">
                              <div className="text-[10px] text-slate-400">EXPECTED</div>
                              <div className="text-emerald-300 break-all">{a.expected}</div>
                            </div>
                            <div className="rounded bg-slate-900 p-1.5">
                              <div className="text-[10px] text-slate-400">ACTUAL</div>
                              <div className="text-rose-300 break-all">{a.actual}</div>
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-slate-400">Jalankan flow atau pilih riwayat run di sidebar untuk melihat hasil &amp; diff.</p>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
