import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ReactFlow,
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  addEdge,
  useEdgesState,
  useNodesState,
  type Connection,
  type Edge,
} from '@xyflow/react';
import {
  AlertCircle,
  CheckCircle2,
  Code2,
  Command,
  GitBranch,
  Moon,
  Play,
  Plus,
  Save,
  Sun,
} from 'lucide-react';
import { api } from './api';
import { VeriKnotNode, type VeriKnotFlowNode } from './components/canvas/VeriKnotNode';
import { YamlEditor } from './components/code/YamlEditor';
import { CommandPalette, type PaletteAction } from './components/CommandPalette';
import { NodeInspector } from './components/inspector/NodeInspector';
import { DiffViewer } from './components/runs/DiffViewer';
import { FlowSidebar } from './components/sidebar/FlowSidebar';
import { dumpFlowYaml, flowSpecToGraph, graphToFlowSpec, parseFlowYaml } from './flowSync';
import type { FlowRunResult, FlowSpec, NodeSpec, RunStatus, StoredFlow, StoredRunSummary } from './types';

const NEW_FLOW_TEMPLATE = `schema_version: 1
id: new-http-flow
name: "New HTTP Verification Flow"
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

const NODE_TYPES = { veriknot: VeriKnotNode };

export default function App() {
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [paletteOpen, setPaletteOpen] = useState(false);

  const [flows, setFlows] = useState<StoredFlow[]>([]);
  const [loadingFlows, setLoadingFlows] = useState(true);
  const [selectedFlowId, setSelectedFlowId] = useState<string | null>(null);
  const [yamlText, setYamlText] = useState<string>(NEW_FLOW_TEMPLATE);
  const [viewMode, setViewMode] = useState<'visual' | 'yaml'>('visual');
  const [rightTab, setRightTab] = useState<'inspector' | 'runs'>('inspector');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  const [runs, setRuns] = useState<StoredRunSummary[]>([]);
  const [activeRun, setActiveRun] = useState<FlowRunResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [nodes, setNodes, onNodesChange] = useNodesState<VeriKnotFlowNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  const { parsedSpec, parseError } = useMemo<{
    parsedSpec: FlowSpec | null;
    parseError: string | undefined;
  }>(() => {
    try {
      return { parsedSpec: parseFlowYaml(yamlText), parseError: undefined };
    } catch (e) {
      return { parsedSpec: null, parseError: String(e) };
    }
  }, [yamlText]);

  const statusByNode = useMemo(() => {
    const map: Record<string, { status: RunStatus; durationMs: number }> = {};
    if (activeRun) {
      for (const n of activeRun.nodes) {
        map[n.node_id] = { status: n.status, durationMs: n.duration_ms };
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

  const loadFlows = useCallback(
    async (selectId?: string) => {
      setLoadingFlows(true);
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
      } finally {
        setLoadingFlows(false);
      }
    },
    [selectedFlowId]
  );

  useEffect(() => {
    void loadFlows();
  }, [loadFlows]);

  useEffect(() => {
    if (!selectedFlowId) return;
    api.listRuns(selectedFlowId, 20).then(setRuns).catch(() => setRuns([]));
  }, [selectedFlowId]);

  const syncGraphIntoYaml = useCallback(
    (nextNodes: VeriKnotFlowNode[], nextEdges: Edge[]) => {
      if (!parsedSpec) return;
      const updated = graphToFlowSpec(parsedSpec, nextNodes, nextEdges);
      setYamlText(dumpFlowYaml(updated));
    },
    [parsedSpec]
  );

  const onConnect = useCallback(
    (params: Connection) => {
      const port = params.sourceHandle || 'pass';
      const stroke =
        port === 'fail'
          ? 'var(--vk-fail)'
          : port === 'always'
          ? 'var(--vk-pending)'
          : 'var(--vk-pass)';
      setEdges((eds) => {
        const next = addEdge(
          {
            ...params,
            label: port,
            animated: port === 'pass',
            style: { stroke, strokeWidth: 1.75 },
            data: { source_port: port },
          },
          eds
        );
        syncGraphIntoYaml(nodes, next);
        return next;
      });
    },
    [nodes, setEdges, syncGraphIntoYaml]
  );

  const handleSave = useCallback(async () => {
    setBusy(true);
    setBanner(null);
    try {
      const currentYaml = parsedSpec
        ? dumpFlowYaml(graphToFlowSpec(parsedSpec, nodes, edges))
        : yamlText;
      const saved = await api.saveFlow(currentYaml, true);
      setBanner({ type: 'ok', text: `Saved '${saved.name}' (${saved.id})` });
      await loadFlows(saved.id);
    } catch (err) {
      setBanner({ type: 'err', text: String(err) });
    } finally {
      setBusy(false);
    }
  }, [edges, loadFlows, nodes, parsedSpec, yamlText]);

  const handleRun = useCallback(async () => {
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
      const updatedRuns = await api.listRuns(selectedFlowId, 20);
      setRuns(updatedRuns);
    } catch (err) {
      setBanner({ type: 'err', text: String(err) });
    } finally {
      setBusy(false);
    }
  }, [selectedFlowId]);

  const handleAddNode = useCallback(
    (nodeType: 'arrange' | 'http_act' | 'assert') => {
      if (!parsedSpec) return;
      const id = `${nodeType}_${parsedSpec.nodes.length + 1}`;
      const newNode: NodeSpec = {
        id,
        type: nodeType,
        aaa_role: nodeType === 'arrange' ? 'arrange' : nodeType === 'assert' ? 'assert' : 'act_assert',
        position: { x: 120 + parsedSpec.nodes.length * 160, y: 180 },
        config:
          nodeType === 'http_act'
            ? { method: 'GET', url: 'https://httpbin.org/get' }
            : nodeType === 'arrange'
            ? { vars: { target_env: 'staging' } }
            : {},
        assertions: nodeType === 'arrange' ? [] : [{ type: 'status_code', expect: 200 }],
      };
      setYamlText(dumpFlowYaml({ ...parsedSpec, nodes: [...parsedSpec.nodes, newNode] }));
      setSelectedNodeId(id);
      setRightTab('inspector');
    },
    [parsedSpec]
  );

  // Global keyboard shortcuts (Cmd/Ctrl+K, Cmd/Ctrl+S, Cmd/Ctrl+Enter)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      if (e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      } else if (e.key.toLowerCase() === 's') {
        e.preventDefault();
        void handleSave();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        void handleRun();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleRun, handleSave]);

  const selectedNodeSpec = useMemo(
    () => parsedSpec?.nodes.find((n) => n.id === selectedNodeId) ?? null,
    [parsedSpec, selectedNodeId]
  );

  const handleUpdateNode = (updated: NodeSpec) => {
    if (!parsedSpec) return;
    const nextNodes = parsedSpec.nodes.map((n) => (n.id === updated.id ? updated : n));
    setYamlText(dumpFlowYaml({ ...parsedSpec, nodes: nextNodes }));
  };

  const handleDeleteNode = (nodeId: string) => {
    if (!parsedSpec) return;
    const nextNodes = parsedSpec.nodes.filter((n) => n.id !== nodeId);
    const nextEdges = parsedSpec.edges.filter((e) => e.from !== nodeId && e.to !== nodeId);
    setYamlText(dumpFlowYaml({ ...parsedSpec, nodes: nextNodes, edges: nextEdges }));
    setSelectedNodeId(null);
  };

  const paletteActions = useMemo<PaletteAction[]>(() => {
    const base: PaletteAction[] = [
      {
        id: 'run',
        category: 'Action',
        label: 'Run Current Flow',
        shortcut: '⌘Enter',
        run: () => void handleRun(),
      },
      {
        id: 'save',
        category: 'Action',
        label: 'Save Flow',
        shortcut: '⌘S',
        run: () => void handleSave(),
      },
      {
        id: 'toggle-view',
        category: 'View',
        label: viewMode === 'visual' ? 'Switch to YAML Editor' : 'Switch to Visual Graph',
        run: () => setViewMode((v) => (v === 'visual' ? 'yaml' : 'visual')),
      },
      {
        id: 'toggle-theme',
        category: 'View',
        label: theme === 'dark' ? 'Switch to Light Theme' : 'Switch to Dark Theme',
        run: () => setTheme((t) => (t === 'dark' ? 'light' : 'dark')),
      },
      {
        id: 'add-arrange',
        category: 'Node',
        label: 'Add Arrange Node',
        run: () => handleAddNode('arrange'),
      },
      {
        id: 'add-http',
        category: 'Node',
        label: 'Add HTTP Act Node',
        run: () => handleAddNode('http_act'),
      },
      {
        id: 'add-assert',
        category: 'Node',
        label: 'Add Assert Node',
        run: () => handleAddNode('assert'),
      },
    ];
    for (const f of flows) {
      base.push({
        id: `flow-${f.id}`,
        category: 'Flow',
        label: `${f.name} (${f.id})`,
        run: () => {
          setSelectedFlowId(f.id);
          setYamlText(f.dsl_yaml);
          setActiveRun(null);
        },
      });
    }
    return base;
  }, [flows, handleAddNode, handleRun, handleSave, theme, viewMode]);

  return (
    <div className="flex h-screen flex-col" style={{ background: 'var(--vk-bg-canvas)', color: 'var(--vk-text-primary)' }}>
      {/* Precision Top Bar */}
      <header
        className="flex items-center justify-between border-b px-4 py-2"
        style={{
          borderColor: 'var(--vk-border)',
          background: 'var(--vk-bg-panel)',
          zIndex: 'var(--vk-z-header)',
        }}
      >
        <div className="flex items-center gap-3">
          <svg width="24" height="24" viewBox="0 0 32 32" aria-hidden="true">
            <rect
              x="2"
              y="2"
              width="28"
              height="28"
              rx="6"
              fill="var(--vk-accent-subtle)"
              stroke="var(--vk-accent)"
              strokeWidth="1.5"
            />
            <path
              d="M9 17 L14 22 L23 10"
              fill="none"
              stroke="var(--vk-accent)"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-sm font-semibold tracking-tight">
                {parsedSpec?.name ?? 'VeriKnot Studio'}
              </h1>
              <span
                className="border px-1.5 py-0.5 font-mono text-[10px]"
                style={{
                  borderColor: 'var(--vk-border)',
                  color: 'var(--vk-text-muted)',
                  borderRadius: 'var(--vk-radius-sm)',
                }}
              >
                {parsedSpec?.schedule?.cron ?? 'manual'}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            aria-label="Open command palette"
            className="hidden items-center gap-1.5 border px-2.5 py-1.5 font-mono text-[11px] sm:inline-flex"
            style={{
              borderColor: 'var(--vk-border)',
              background: 'var(--vk-bg-input)',
              color: 'var(--vk-text-secondary)',
              borderRadius: 'var(--vk-radius-sm)',
            }}
          >
            <Command className="h-3 w-3" />
            <span>K</span>
          </button>

          <button
            type="button"
            onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            className="border p-1.5"
            style={{
              borderColor: 'var(--vk-border)',
              background: 'var(--vk-bg-elevated)',
              color: 'var(--vk-text-secondary)',
              borderRadius: 'var(--vk-radius-sm)',
            }}
          >
            {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </button>

          <button
            type="button"
            onClick={() => setViewMode(viewMode === 'visual' ? 'yaml' : 'visual')}
            className="inline-flex items-center gap-1.5 border px-2.5 py-1.5 text-xs font-medium"
            style={{
              borderColor: 'var(--vk-border)',
              background: 'var(--vk-bg-elevated)',
              color: 'var(--vk-text-primary)',
              borderRadius: 'var(--vk-radius-sm)',
            }}
          >
            {viewMode === 'visual' ? (
              <Code2 className="h-3.5 w-3.5" />
            ) : (
              <GitBranch className="h-3.5 w-3.5" />
            )}
            <span>{viewMode === 'visual' ? 'YAML' : 'Graph'}</span>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-1.5 border px-2.5 py-1.5 text-xs font-medium disabled:opacity-50"
            style={{
              borderColor: 'var(--vk-border)',
              background: 'var(--vk-bg-elevated)',
              color: 'var(--vk-text-primary)',
              borderRadius: 'var(--vk-radius-sm)',
            }}
          >
            <Save className="h-3.5 w-3.5" />
            <span>Save</span>
          </button>

          <button
            type="button"
            disabled={busy || !selectedFlowId}
            onClick={() => void handleRun()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
            style={{
              background: 'var(--vk-accent)',
              color: 'var(--vk-accent-fg)',
              borderRadius: 'var(--vk-radius-sm)',
            }}
          >
            <Play className="h-3.5 w-3.5" />
            <span>{busy ? 'Running...' : 'Run Flow'}</span>
          </button>
        </div>
      </header>

      {/* Status Banner */}
      {banner && (
        <div
          className="flex items-center gap-2 border-b px-4 py-1.5 font-mono text-[11px]"
          style={{
            borderColor: banner.type === 'ok' ? 'var(--vk-pass-border)' : 'var(--vk-fail-border)',
            background: banner.type === 'ok' ? 'var(--vk-pass-bg)' : 'var(--vk-fail-bg)',
            color: banner.type === 'ok' ? 'var(--vk-pass)' : 'var(--vk-fail)',
          }}
        >
          {banner.type === 'ok' ? (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          ) : (
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          )}
          <span>{banner.text}</span>
        </div>
      )}

      {/* Main 3-Pane Workbench */}
      <div className="flex flex-1 overflow-hidden">
        <FlowSidebar
          flows={flows}
          loading={loadingFlows}
          selectedFlowId={selectedFlowId}
          runs={runs}
          onSelectFlow={(f) => {
            setSelectedFlowId(f.id);
            setYamlText(f.dsl_yaml);
            setActiveRun(null);
          }}
          onNewFlow={() => {
            setSelectedFlowId(null);
            setActiveRun(null);
            setYamlText(NEW_FLOW_TEMPLATE);
          }}
          onSelectRun={async (runId) => {
            const detail = await api.getRun(runId);
            setActiveRun(detail);
            setRightTab('runs');
          }}
        />

        {/* Center Workbench */}
        <main className="relative flex-1 overflow-hidden">
          {viewMode === 'visual' ? (
            <>
              <div
                className="absolute left-3 top-3 flex gap-1.5"
                style={{ zIndex: 'var(--vk-z-canvas-controls)' }}
              >
                {(['arrange', 'http_act', 'assert'] as const).map((nt) => (
                  <button
                    key={nt}
                    type="button"
                    onClick={() => handleAddNode(nt)}
                    className="inline-flex items-center gap-1 border px-2.5 py-1 font-mono text-[11px] font-medium"
                    style={{
                      borderColor: 'var(--vk-border-strong)',
                      background: 'var(--vk-bg-panel)',
                      color: 'var(--vk-text-primary)',
                      borderRadius: 'var(--vk-radius-sm)',
                    }}
                  >
                    <Plus className="h-3 w-3" style={{ color: 'var(--vk-accent)' }} />
                    <span>{nt === 'arrange' ? 'Arrange' : nt === 'http_act' ? 'HTTP Act' : 'Assert'}</span>
                  </button>
                ))}
              </div>

              <ReactFlow
                nodes={nodes}
                edges={edges}
                nodeTypes={NODE_TYPES}
                onNodesChange={onNodesChange}
                onEdgesChange={onEdgesChange}
                onNodeDragStop={() => syncGraphIntoYaml(nodes, edges)}
                onNodeClick={(_, node) => {
                  setSelectedNodeId(node.id);
                  setRightTab('inspector');
                }}
                onConnect={onConnect}
                fitView
                colorMode={theme}
              >
                <Background
                  variant={BackgroundVariant.Dots}
                  color="var(--vk-grid-dot)"
                  gap={18}
                  size={1.2}
                />
                <Controls />
                <MiniMap
                  nodeColor="var(--vk-border-strong)"
                  maskColor={theme === 'dark' ? 'rgba(11, 14, 17, 0.7)' : 'rgba(246, 247, 244, 0.7)'}
                />
              </ReactFlow>
            </>
          ) : (
            <YamlEditor
              value={yamlText}
              onChange={setYamlText}
              valid={Boolean(parsedSpec)}
              errorText={parseError}
            />
          )}
        </main>

        {/* Right Panel */}
        <aside
          className="flex w-96 shrink-0 flex-col border-l"
          style={{
            borderColor: 'var(--vk-border)',
            background: 'var(--vk-bg-panel)',
          }}
        >
          <div
            className="grid grid-cols-2 border-b text-[11px] font-medium"
            style={{ borderColor: 'var(--vk-border)', background: 'var(--vk-bg-elevated)' }}
          >
            <button
              type="button"
              onClick={() => setRightTab('inspector')}
              className="border-b-2 py-2.5 uppercase tracking-wider"
              style={{
                borderColor: rightTab === 'inspector' ? 'var(--vk-accent)' : 'transparent',
                color: rightTab === 'inspector' ? 'var(--vk-text-primary)' : 'var(--vk-text-muted)',
              }}
            >
              Node Inspector
            </button>
            <button
              type="button"
              onClick={() => setRightTab('runs')}
              className="border-b-2 py-2.5 uppercase tracking-wider"
              style={{
                borderColor: rightTab === 'runs' ? 'var(--vk-accent)' : 'transparent',
                color: rightTab === 'runs' ? 'var(--vk-text-primary)' : 'var(--vk-text-muted)',
              }}
            >
              Run Result / Diff
            </button>
          </div>

          <div className="flex-1 overflow-y-auto">
            {rightTab === 'inspector' ? (
              <NodeInspector
                node={selectedNodeSpec}
                onChange={handleUpdateNode}
                onDelete={handleDeleteNode}
              />
            ) : (
              <DiffViewer run={activeRun} />
            )}
          </div>
        </aside>
      </div>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        actions={paletteActions}
      />
    </div>
  );
}
