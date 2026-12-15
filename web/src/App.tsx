import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Background,
  BackgroundVariant,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  addEdge,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type Connection,
} from '@xyflow/react';
import {
  ArrowLeft,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Terminal,
} from 'lucide-react';
import { api } from './api';
import { CanvasControls } from './components/canvas/CanvasControls';
import {
  ExecutionConsole,
  buildLogEntriesFromNodeResult,
  buildLogEntriesFromRun,
  makeConsoleEntry,
  type ConsoleLogEntry,
} from './components/canvas/ExecutionConsole';
import { NodePicker } from './components/canvas/NodePicker';
import type { OutputPortId } from './components/canvas/portConstants';
import { VeriKnotEdge, type VeriKnotFlowEdge } from './components/canvas/VeriKnotEdge';
import { VeriKnotNode, type VeriKnotFlowNode } from './components/canvas/VeriKnotNode';
import { CommandPalette, type PaletteAction } from './components/CommandPalette';
import { FlowSummaryPanel } from './components/inspector/FlowSummaryPanel';
import { NodeDetailModal } from './components/inspector/NodeDetailModal';
import { NodeInspector } from './components/inspector/NodeInspector';
import { RunsView } from './components/runs/RunsView';
import { SettingsView } from './components/settings/SettingsView';
import { YamlModal } from './components/settings/YamlModal';
import { TemplateGalleryModal } from './components/modals/TemplateGalleryModal';
import { ImportModal } from './components/modals/ImportModal';
import { VersionHistoryModal } from './components/modals/VersionHistoryModal';
import { FlowSidebar } from './components/shell/FlowSidebar';
import { Header, type MainTab, type SaveState } from './components/shell/Header';
import { ToastStack, type ToastItem } from './components/ui/Toast';
import { dumpFlowYaml, flowSpecToGraph, graphToFlowSpec, parseFlowYaml } from './flowSync';
import { autoLayoutSpec, GRID_SNAP, wouldCreateCycle } from './lib/layout';
import { getNodeMeta } from './lib/nodeMeta';
import type { NodeTypeMeta } from './lib/nodeMeta';
import {
  VariableSuggestionsContext,
  type VariableSuggestion,
} from './lib/variableSuggestions';
import type {
  EdgeSpec,
  FlowRunResult,
  FlowSpec,
  NodeOutput,
  NodeSpec,
  StoredEnvironment,
  StoredFlow,
  StoredRunSummary,
} from './types';

const NEW_FLOW_TEMPLATE = `schema_version: 1
id: new-http-flow
name: "New HTTP verification"
schedule:
  cron: "*/1 * * * *"
  overlap_policy: skip_if_running
nodes: []
edges: []
`;

const NODE_TYPES = { veriknot: VeriKnotNode };
const EDGE_TYPES = { veriknot: VeriKnotEdge };
const THEME_STORAGE_KEY = 'veriknot-theme';

function getInitialTheme(): 'light' | 'dark' {
  const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
  if (saved === 'light' || saved === 'dark') return saved;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

type PickerTarget =
  | { kind: 'canvas' }
  | { kind: 'port'; sourceNodeId: string; port: OutputPortId }
  | { kind: 'edge'; edgeId: string; source: string; target: string; port: string };

function StudioInner() {
  const rf = useReactFlow();

  const [theme, setTheme] = useState<'light' | 'dark'>(getInitialTheme);
  const [activeTab, setActiveTab] = useState<MainTab>('editor');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [rightCollapsed, setRightCollapsed] = useState(false);
  const [rightWidth, setRightWidth] = useState(420);
  const [resizingRight, setResizingRight] = useState(false);

  const [paletteOpen, setPaletteOpen] = useState(false);
  const [yamlModalOpen, setYamlModalOpen] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [versionHistoryOpen, setVersionHistoryOpen] = useState(false);
  const [pickerTarget, setPickerTarget] = useState<PickerTarget | null>(null);
  const [pinnedOutputs, setPinnedOutputs] = useState<Record<string, NodeOutput>>({});
  const [expandedNodeId, setExpandedNodeId] = useState<string | null>(null);

  const [canvasLocked, setCanvasLocked] = useState(false);
  const [showMinimap, setShowMinimap] = useState(true);

  useEffect(() => {
    if (activeTab !== 'editor') return;
    const frame = window.requestAnimationFrame(() => {
      rf.fitView({ padding: 0.3, minZoom: 0.25, maxZoom: 1.1 });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeTab, rightCollapsed, rf]);

  const [flows, setFlows] = useState<StoredFlow[]>([]);
  const [loadingFlows, setLoadingFlows] = useState(true);
  const [selectedFlowId, setSelectedFlowId] = useState<string | null>(null);
  const [scheduleActive, setScheduleActive] = useState(false);

  const [yamlText, setYamlText] = useState<string>(NEW_FLOW_TEMPLATE);
  const [savedYamlSnapshot, setSavedYamlSnapshot] = useState<string>(NEW_FLOW_TEMPLATE);
  const [saveState, setSaveState] = useState<SaveState>('saved');

  // Undo / Redo stacks of YAML strings
  const [undoStack, setUndoStack] = useState<string[]>([]);
  const [redoStack, setRedoStack] = useState<string[]>([]);

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  // Runs state
  const [runs, setRuns] = useState<StoredRunSummary[]>([]);
  const [loadingRuns, setLoadingRuns] = useState(false);
  const [runsError, setRunsError] = useState<string | null>(null);
  const [selectedRun, setSelectedRun] = useState<FlowRunResult | null>(null);
  const [canvasRunOverlay, setCanvasRunOverlay] = useState<FlowRunResult | null>(null);
  const [viewingHistoricalRun, setViewingHistoricalRun] = useState(false);
  const [running, setRunning] = useState(false);
  const [runningNodeId, setRunningNodeId] = useState<string | null>(null);
  const [consoleOpen, setConsoleOpen] = useState(false);
  const [consoleLogs, setConsoleLogs] = useState<ConsoleLogEntry[]>([]);

  const appendConsoleLogs = useCallback((entries: ConsoleLogEntry[]) => {
    setConsoleLogs((prev) => [...prev, ...entries].slice(-300));
  }, []);

  const [lastRunByFlow, setLastRunByFlow] = useState<
    Record<string, Pick<StoredRunSummary, 'status' | 'duration_ms' | 'finished_at'>>
  >({});
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const [nodes, setNodes, onNodesChange] = useNodesState<VeriKnotFlowNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<VeriKnotFlowEdge>([]);

  const pushToast = useCallback((tone: ToastItem['tone'], message: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, tone, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  }, [theme]);

  // Track unsaved state
  useEffect(() => {
    if (saveState === 'saving') return;
    setSaveState(yamlText === savedYamlSnapshot ? 'saved' : 'unsaved');
  }, [yamlText, savedYamlSnapshot, saveState]);

  // Warn on browser unload when unsaved
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (yamlText !== savedYamlSnapshot) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [yamlText, savedYamlSnapshot]);

  const applyYamlChange = useCallback(
    (nextYaml: string) => {
      setUndoStack((prev) => [...prev.slice(-39), yamlText]);
      setRedoStack([]);
      setYamlText(nextYaml);
    },
    [yamlText]
  );

  const handleUndo = useCallback(() => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const previous = prev[prev.length - 1];
      setRedoStack((r) => [...r, yamlText]);
      setYamlText(previous);
      return prev.slice(0, -1);
    });
  }, [yamlText]);

  const handleRedo = useCallback(() => {
    setRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const next = prev[prev.length - 1];
      setUndoStack((u) => [...u, yamlText]);
      setYamlText(next);
      return prev.slice(0, -1);
    });
  }, [yamlText]);

  const { parsedSpec, parseError } = useMemo<{
    parsedSpec: FlowSpec | null;
    parseError: string | undefined;
  }>(() => {
    try {
      return { parsedSpec: parseFlowYaml(yamlText), parseError: undefined };
    } catch (e) {
      return { parsedSpec: null, parseError: e instanceof Error ? e.message : String(e) };
    }
  }, [yamlText]);

  // Extract flow-level vars from first arrange node
  const flowVars = useMemo<Record<string, string>>(() => {
    const arrange = parsedSpec?.nodes.find((n) => n.type === 'arrange');
    if (arrange?.config?.vars && typeof arrange.config.vars === 'object') {
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(arrange.config.vars as Record<string, unknown>)) {
        out[k] = String(v);
      }
      return out;
    }
    return {};
  }, [parsedSpec]);

  const [defaultEnv, setDefaultEnv] = useState<StoredEnvironment | null>(null);
  useEffect(() => {
    void api
      .listEnvironments()
      .then((envs) => {
        setDefaultEnv(envs.find((e) => e.is_default) ?? envs[0] ?? null);
      })
      .catch(() => {});
  }, [activeTab]);

  const variableSuggestions = useMemo<VariableSuggestion[]>(() => {
    const list: VariableSuggestion[] = [];
    const seen = new Set<string>();
    const push = (item: VariableSuggestion) => {
      if (seen.has(item.token)) return;
      seen.add(item.token);
      list.push(item);
    };

    for (const node of parsedSpec?.nodes ?? []) {
      if (node.type === 'arrange' && node.config?.vars && typeof node.config.vars === 'object') {
        for (const [k, v] of Object.entries(node.config.vars as Record<string, unknown>)) {
          push({
            token: `vars.${k}`,
            label: `vars.${k}`,
            category: 'Arrange',
            preview: String(v),
          });
        }
      }
    }

    if (defaultEnv) {
      for (const [k, v] of Object.entries(defaultEnv.variables ?? {})) {
        push({
          token: `env.${k}`,
          label: `env.${k}`,
          category: 'Environment',
          preview: v,
        });
      }
      for (const k of defaultEnv.secret_keys ?? []) {
        push({
          token: `secret.${k}`,
          label: `secret.${k}`,
          category: 'Secret',
          preview: '••••••',
        });
      }
    }

    const overlayByNode = new Map(
      (canvasRunOverlay?.nodes ?? []).map((n) => [n.node_id, n])
    );

    for (const node of parsedSpec?.nodes ?? []) {
      if (node.id === selectedNodeId || node.type === 'arrange' || node.type === 'assert') {
        continue;
      }
      const prevRun = overlayByNode.get(node.id);
      for (const key of Object.keys(node.extract ?? {})) {
        push({
          token: `nodes.${node.id}.extract.${key}`,
          label: `nodes.${node.id}.extract.${key}`,
          category: 'Node Extract',
          preview: prevRun?.extracted?.[key],
        });
      }
      if (node.type === 'cli_act') {
        push({
          token: `nodes.${node.id}.exit_code`,
          label: `nodes.${node.id}.exit_code`,
          category: 'Node Output',
          preview: prevRun?.output?.exit_code != null ? String(prevRun.output.exit_code) : undefined,
        });
        push({
          token: `nodes.${node.id}.stdout`,
          label: `nodes.${node.id}.stdout`,
          category: 'Node Output',
        });
      } else {
        push({
          token: `nodes.${node.id}.status_code`,
          label: `nodes.${node.id}.status_code`,
          category: 'Node Output',
          preview:
            prevRun?.output?.status_code != null ? String(prevRun.output.status_code) : undefined,
        });
        push({
          token: `nodes.${node.id}.body`,
          label: `nodes.${node.id}.body`,
          category: 'Node Output',
        });
      }
    }

    return list;
  }, [canvasRunOverlay, defaultEnv, parsedSpec, selectedNodeId]);

  const loadRunsForFlow = useCallback(async (flowId: string) => {
    setLoadingRuns(true);
    setRunsError(null);
    setRuns([]);
    try {
      const list = await api.listRuns(flowId, 30);
      setRuns(list);
      setLastRunByFlow((prev) => {
        const latestRun = list[0];
        if (latestRun) {
          return {
            ...prev,
            [flowId]: {
              status: latestRun.status,
              duration_ms: latestRun.duration_ms,
              finished_at: latestRun.finished_at,
            },
          };
        }
        const next = { ...prev };
        delete next[flowId];
        return next;
      });
    } catch (err) {
      setRunsError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingRuns(false);
    }
  }, []);

  const lastRunForHeader = useMemo(() => {
    if (!selectedFlowId || loadingRuns) return null;
    const latestRun = runs.find((run) => run.flow_id === selectedFlowId);
    return latestRun
      ? { status: latestRun.status, finishedAt: latestRun.finished_at }
      : null;
  }, [loadingRuns, runs, selectedFlowId]);

  const selectStoredFlow = useCallback(
    (flow: StoredFlow, skipGuard = false) => {
      if (!skipGuard && yamlText !== savedYamlSnapshot) {
        if (!window.confirm('You have unsaved changes. Discard them and switch flow?')) {
          return;
        }
      }
      let nextYaml = flow.dsl_yaml;
      try {
        const spec = parseFlowYaml(flow.dsl_yaml);
        const needsLayout = spec.nodes.some(
          (n) => !n.position || (n.position.x === 0 && n.position.y === 0)
        );
        if (needsLayout && spec.nodes.length > 0) {
          nextYaml = dumpFlowYaml(autoLayoutSpec(spec));
        }
      } catch {
        // Keep raw YAML so user can inspect/fix
      }
      setSelectedFlowId(flow.id);
      setScheduleActive(flow.enabled);
      setYamlText(nextYaml);
      setSavedYamlSnapshot(nextYaml);
      setUndoStack([]);
      setRedoStack([]);
      setSelectedNodeId(null);
      setCanvasRunOverlay(null);
      setViewingHistoricalRun(false);
      setSelectedRun(null);
      void loadRunsForFlow(flow.id);
      setTimeout(() => {
        rf.fitView({ padding: 0.3, minZoom: 0.25, maxZoom: 1.1 });
      }, 40);
    },
    [loadRunsForFlow, rf, savedYamlSnapshot, yamlText]
  );

  const loadFlows = useCallback(
    async (preferId?: string) => {
      setLoadingFlows(true);
      try {
        const list = await api.listFlows();
        setFlows(list);
        const target = list.find((f) => f.id === (preferId ?? selectedFlowId)) ?? list[0];
        if (target) {
          selectStoredFlow(target, true);
        }
      } catch (err) {
        pushToast('error', `Failed to load flows: ${String(err)}`);
      } finally {
        setLoadingFlows(false);
      }
    },
    [pushToast, selectStoredFlow, selectedFlowId]
  );

  const initializedRef = useRef(false);
  useEffect(() => {
    if (!initializedRef.current) {
      initializedRef.current = true;
      void loadFlows();
    }
  }, [loadFlows]);

  // Node mutations
  const updateSpec = useCallback(
    (nextSpec: FlowSpec) => {
      applyYamlChange(dumpFlowYaml(nextSpec));
    },
    [applyYamlChange]
  );

  const handleDeleteNode = useCallback(
    (nodeId: string) => {
      if (!parsedSpec) return;
      updateSpec({
        ...parsedSpec,
        nodes: parsedSpec.nodes.filter((n) => n.id !== nodeId),
        edges: parsedSpec.edges.filter((e) => e.from !== nodeId && e.to !== nodeId),
      });
      setSelectedNodeId((cur) => (cur === nodeId ? null : cur));
    },
    [parsedSpec, updateSpec]
  );

  const handleDuplicateNode = useCallback(
    (nodeId: string) => {
      if (!parsedSpec) return;
      const src = parsedSpec.nodes.find((n) => n.id === nodeId);
      if (!src) return;
      const newId = `${src.id}_copy_${parsedSpec.nodes.length + 1}`;
      const copy: NodeSpec = {
        ...JSON.parse(JSON.stringify(src)),
        id: newId,
        name: `${src.name || src.id} (copy)`,
        position: {
          x: (src.position?.x ?? 120) + 32,
          y: (src.position?.y ?? 160) + 48,
        },
      };
      updateSpec({ ...parsedSpec, nodes: [...parsedSpec.nodes, copy] });
      setSelectedNodeId(newId);
    },
    [parsedSpec, updateSpec]
  );

  const handleToggleDisableNode = useCallback(
    (nodeId: string) => {
      if (!parsedSpec) return;
      updateSpec({
        ...parsedSpec,
        nodes: parsedSpec.nodes.map((n) =>
          n.id === nodeId
            ? { ...n, config: { ...n.config, disabled: !n.config?.disabled } }
            : n
        ),
      });
    },
    [parsedSpec, updateSpec]
  );

  const handleDeleteEdge = useCallback(
    (edgeId: string) => {
      if (!parsedSpec) return;
      updateSpec({
        ...parsedSpec,
        edges: parsedSpec.edges.filter((e, i) => {
          const port = e.source_port || 'pass';
          const computedId = e.id || `edge-${e.from}-${e.to}-${port}-${i}`;
          return computedId !== edgeId;
        }),
      });
    },
    [parsedSpec, updateSpec]
  );

  const handleInsertNodeFromPicker = useCallback(
    (meta: NodeTypeMeta) => {
      if (!parsedSpec || !pickerTarget) return;
      const baseNum = parsedSpec.nodes.length + 1;
      const newId = `${meta.type}_${baseNum}`;

      let pos = { x: 128 + parsedSpec.nodes.length * 64, y: 208 };
      let nextEdges: EdgeSpec[] = [...parsedSpec.edges];

      if (pickerTarget.kind === 'port') {
        const src = parsedSpec.nodes.find((n) => n.id === pickerTarget.sourceNodeId);
        if (src?.position) {
          pos = { x: src.position.x + 384, y: src.position.y };
        }
        nextEdges.push({
          from: pickerTarget.sourceNodeId,
          source_port: pickerTarget.port,
          to: newId,
        });
      } else if (pickerTarget.kind === 'edge') {
        const src = parsedSpec.nodes.find((n) => n.id === pickerTarget.source);
        const dst = parsedSpec.nodes.find((n) => n.id === pickerTarget.target);
        if (src?.position && dst?.position) {
          pos = {
            x: Math.round((src.position.x + dst.position.x) / 2),
            y: Math.round((src.position.y + dst.position.y) / 2),
          };
        }
        nextEdges = nextEdges.filter(
          (e) =>
            !(
              e.from === pickerTarget.source &&
              e.to === pickerTarget.target &&
              (e.source_port || 'pass') === pickerTarget.port
            )
        );
        nextEdges.push(
          { from: pickerTarget.source, source_port: pickerTarget.port, to: newId },
          { from: newId, source_port: 'pass', to: pickerTarget.target }
        );
      }

      const newNode: NodeSpec = {
        id: newId,
        name: meta.label,
        type: meta.type,
        aaa_role: meta.defaultRole,
        position: pos,
        config:
          meta.type === 'http_act'
            ? { method: 'GET', url: 'https://api.example.com/health', timeout_ms: 15000 }
            : meta.type === 'cli_act'
            ? { command: 'echo', args: ['{"status":"ok"}'], timeout_ms: 10000 }
            : meta.type === 'adapter_act'
            ? { framework: 'pytest', args: [], timeout_ms: 60000 }
            : meta.type === 'graphql_act'
            ? {
                url: 'https://api.example.com/graphql',
                query: 'query Health { __typename }',
                fail_on_graphql_errors: true,
                timeout_ms: 15000,
              }
            : meta.type === 'ws_act'
            ? {
                url: 'wss://echo.example.com/ws',
                send_messages: ['{"type":"ping"}'],
                expect_messages: 1,
                timeout_ms: 10000,
              }
            : meta.type === 'browser_act'
            ? {
                url: 'https://example.com',
                screenshot: 'on_failure',
                timeout_ms: 30000,
                steps: [
                  { action: 'wait_for', selector: 'h1', timeout_ms: 5000 },
                  { action: 'assert_text', selector: 'h1', contains: 'Example' },
                ],
              }
            : meta.type === 'tcp_act'
            ? { host: '127.0.0.1', port: 5432, expect_banner: false, timeout_ms: 5000 }
            : meta.type === 'dns_act'
            ? { host: 'example.com', record_type: 'ANY', timeout_ms: 5000 }
            : meta.type === 'tls_act'
            ? { host: 'example.com', port: 443, min_days_remaining: 14, timeout_ms: 10000 }
            : meta.type === 'delay'
            ? { duration_ms: 1000 }
            : meta.type === 'subflow'
            ? { flow_id: '', vars: {} }
            : meta.type === 'arrange'
            ? { vars: { base_url: 'https://api.example.com' } }
            : {},
        assertions:
          meta.type === 'arrange' ||
          meta.type === 'delay' ||
          meta.type === 'adapter_act' ||
          meta.type === 'browser_act' ||
          meta.type === 'tcp_act' ||
          meta.type === 'dns_act' ||
          meta.type === 'tls_act' ||
          meta.type === 'subflow'
            ? []
            : meta.type === 'cli_act'
            ? [{ type: 'exit_code', expect: 0 }]
            : meta.type === 'ws_act'
            ? [{ type: 'status_code', expect: 101 }]
            : [{ type: 'status_code', expect: 200 }],
      };

      updateSpec({
        ...parsedSpec,
        nodes: [...parsedSpec.nodes, newNode],
        edges: nextEdges,
      });
      setSelectedNodeId(newId);
      setRightCollapsed(false);
    },
    [parsedSpec, pickerTarget, updateSpec]
  );

  const handleRunSingleNode = useCallback(
    async (nodeId: string) => {
      const flowId = selectedFlowId ?? parsedSpec?.id;
      if (!flowId || !parsedSpec) return;
      if (running || runningNodeId) return;
      setRunningNodeId(nodeId);
      setViewingHistoricalRun(false);
      setConsoleOpen(true);
      appendConsoleLogs([makeConsoleEntry('info', nodeId, `Running step "${nodeId}"...`, nodeId)]);
      try {
        const res = await api.runSingleNode(flowId, nodeId, yamlText);
        appendConsoleLogs(buildLogEntriesFromNodeResult(res));
        setCanvasRunOverlay((prev) => {
          const base: FlowRunResult = prev ?? {
            run_id: `node-${Date.now()}`,
            flow_id: flowId,
            status: res.status,
            duration_ms: res.duration_ms,
            started_at: new Date().toISOString(),
            finished_at: new Date().toISOString(),
            nodes: [],
          };
          return {
            ...base,
            nodes: [...base.nodes.filter((n) => n.node_id !== nodeId), res],
          };
        });
        pushToast(
          res.status === 'PASSED' ? 'success' : 'error',
          res.status === 'PASSED'
            ? `Step "${nodeId}" passed (${res.duration_ms} ms)`
            : `Step "${nodeId}" ${res.status.toLowerCase()} (${res.duration_ms} ms)`
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        appendConsoleLogs([makeConsoleEntry('error', nodeId, `Step run error: ${msg}`, nodeId)]);
        pushToast('error', `Step run error: ${msg}`);
      } finally {
        setRunningNodeId(null);
      }
    },
    [appendConsoleLogs, parsedSpec, pushToast, running, runningNodeId, selectedFlowId, yamlText]
  );

  const handleTogglePin = useCallback(
    (nodeId: string, output: NodeOutput) => {
      setPinnedOutputs((prev) => {
        const next = { ...prev };
        if (next[nodeId]) {
          delete next[nodeId];
          pushToast('info', `Unpinned output for "${nodeId}"`);
        } else {
          next[nodeId] = output;
          pushToast('success', `Pinned output for "${nodeId}"`);
        }
        return next;
      });
    },
    [pushToast]
  );

  const handleRunUpToNode = useCallback(
    async (nodeId: string) => {
      if (!selectedFlowId || !parsedSpec || running || runningNodeId) return;
      setRunning(true);
      try {
        const res = await api.runFlow(selectedFlowId, {
          dsl_yaml: yamlText,
          pinned_outputs: pinnedOutputs,
          up_to_node: nodeId,
        });
        setSelectedRun(res);
        pushToast(
          res.status === 'PASSED' ? 'success' : 'error',
          `Partial run up to "${nodeId}": ${res.status} (${res.duration_ms} ms)`
        );
      } catch (err) {
        pushToast('error', err instanceof Error ? err.message : String(err));
      } finally {
        setRunning(false);
      }
    },
    [parsedSpec, pinnedOutputs, pushToast, running, runningNodeId, selectedFlowId, yamlText]
  );

  // Sync YAML -> React Flow graph
  useEffect(() => {
    if (!parsedSpec) return;
    const g = flowSpecToGraph(parsedSpec, canvasRunOverlay, {
      readOnly: viewingHistoricalRun,
      running,
      runningNodeId,
      pinnedNodeIds: new Set(Object.keys(pinnedOutputs)),
      onAddFromPort: (sourceNodeId, port) =>
        setPickerTarget({ kind: 'port', sourceNodeId, port }),
      onRunNode: (nodeId) => void handleRunSingleNode(nodeId),
      onRunUpToNode: (nodeId) => void handleRunUpToNode(nodeId),
      onDuplicateNode: handleDuplicateNode,
      onDeleteNode: handleDeleteNode,
      onToggleDisableNode: handleToggleDisableNode,
      onExpandNode: (nodeId) => setExpandedNodeId(nodeId),
      onInsertBetween: (edgeId, source, target, port) =>
        setPickerTarget({ kind: 'edge', edgeId, source, target, port }),
      onDeleteEdge: handleDeleteEdge,
    });
    setNodes((prev) => {
      const prevById = new Map(prev.map((p) => [p.id, p]));
      return g.nodes.map((n) => {
        const existing = prevById.get(n.id);
        return existing
          ? { ...n, selected: existing.selected, measured: existing.measured }
          : n;
      });
    });
    setEdges(g.edges);
  }, [
    parsedSpec,
    canvasRunOverlay,
    viewingHistoricalRun,
    running,
    runningNodeId,
    handleRunSingleNode,
    handleDeleteEdge,
    handleDeleteNode,
    handleDuplicateNode,
    handleToggleDisableNode,
    setEdges,
    setNodes,
  ]);

  const onConnect = useCallback(
    (params: Connection) => {
      if (!parsedSpec || !params.source || !params.target || viewingHistoricalRun) return;
      if (wouldCreateCycle(parsedSpec.edges, params.source, params.target)) {
        pushToast('error', 'Connection rejected: flows must remain acyclic (no loops).');
        return;
      }
      const port = (params.sourceHandle || 'pass') as OutputPortId;
      setEdges((eds) => {
        const next = addEdge(
          {
            ...params,
            type: 'veriknot',
            data: { source_port: port },
          } as VeriKnotFlowEdge,
          eds
        );
        applyYamlChange(dumpFlowYaml(graphToFlowSpec(parsedSpec, nodes, next)));
        return next;
      });
    },
    [applyYamlChange, nodes, parsedSpec, pushToast, setEdges, viewingHistoricalRun]
  );

  const handleTidyUp = useCallback(() => {
    if (!parsedSpec || viewingHistoricalRun) return;
    const laidOut = autoLayoutSpec(parsedSpec);
    updateSpec(laidOut);
    setTimeout(() => {
      rf.fitView({ padding: 0.3, minZoom: 0.25, maxZoom: 1.1 });
    }, 40);
  }, [parsedSpec, rf, updateSpec, viewingHistoricalRun]);

  const handleSave = useCallback(
    async (overrideActive?: boolean) => {
      setSaveState('saving');
      try {
        const activeFlag = overrideActive ?? scheduleActive;
        const currentYaml = parsedSpec
          ? dumpFlowYaml(graphToFlowSpec(parsedSpec, nodes, edges))
          : yamlText;
        const saved = await api.saveFlow(currentYaml, activeFlag);
        setSavedYamlSnapshot(currentYaml);
        setYamlText(currentYaml);
        setSaveState('saved');
        setSelectedFlowId(saved.id);
        setScheduleActive(saved.enabled);
        const list = await api.listFlows();
        setFlows(list);
        pushToast('success', `Saved "${saved.name}"`);
      } catch (err) {
        setSaveState('unsaved');
        pushToast('error', `Save failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
    [edges, nodes, parsedSpec, pushToast, scheduleActive, yamlText]
  );

  const handleRun = useCallback(
    async (flowIdOverride?: string) => {
      if (running) return;
      const targetId = flowIdOverride ?? selectedFlowId ?? parsedSpec?.id;
      if (!targetId) {
        pushToast('error', 'Fix YAML errors before running.');
        return;
      }
      const isCurrentDraft = !flowIdOverride && (saveState !== 'saved' || !selectedFlowId);
      const currentYaml = parsedSpec
        ? dumpFlowYaml(graphToFlowSpec(parsedSpec, nodes, edges))
        : yamlText;

      setRunning(true);
      setRunningNodeId(null);
      setViewingHistoricalRun(false);
      setConsoleOpen(true);
      pushToast('info', 'Run started');
      appendConsoleLogs([
        makeConsoleEntry(
          'info',
          'runner',
          `Starting "${targetId}"${isCurrentDraft ? ' (unsaved draft)' : ''}...`
        ),
      ]);

      const finishWithResult = async (res: FlowRunResult, streamedNodes = false) => {
        if (!streamedNodes) {
          appendConsoleLogs(buildLogEntriesFromRun(res));
        } else {
          appendConsoleLogs([
            makeConsoleEntry(
              res.status === 'PASSED' ? 'pass' : 'error',
              'runner',
              `Finished ${res.status} in ${res.duration_ms} ms${
                res.trace_id ? ` (trace ${res.trace_id.slice(0, 12)})` : ''
              }`
            ),
          ]);
        }
        setRunningNodeId(null);
        setCanvasRunOverlay(res);
        setSelectedRun(res);
        setLastRunByFlow((prev) => ({
          ...prev,
          [targetId]: {
            status: res.status,
            duration_ms: res.duration_ms,
            finished_at: res.finished_at,
          },
        }));
        if (selectedFlowId === targetId) {
          await loadRunsForFlow(targetId);
        }
        pushToast(
          res.status === 'PASSED' ? 'success' : 'error',
          res.status === 'PASSED'
            ? `Run passed in ${res.duration_ms} ms`
            : `Run failed in ${res.duration_ms} ms`
        );
        setRunning(false);
      };

      if (!isCurrentDraft && typeof EventSource !== 'undefined') {
        let sawEvent = false;
        api.streamFlowRun(targetId, {
          onEvent: (ev) => {
            sawEvent = true;
            if (ev.type === 'run_started') {
              setCanvasRunOverlay({
                run_id: ev.run_id,
                flow_id: ev.flow_id,
                status: 'PASSED',
                duration_ms: 0,
                started_at: ev.started_at,
                finished_at: ev.started_at,
                nodes: [],
              });
            } else if (ev.type === 'node_started') {
              setRunningNodeId(ev.node_id);
              appendConsoleLogs([
                makeConsoleEntry(
                  'info',
                  ev.node_id,
                  `Running [${ev.node_type}] (${ev.index + 1}/${ev.total_nodes})...`,
                  ev.node_id
                ),
              ]);
            } else if (ev.type === 'node_finished') {
              setRunningNodeId((curr) => (curr === ev.result.node_id ? null : curr));
              appendConsoleLogs(buildLogEntriesFromNodeResult(ev.result));
              setCanvasRunOverlay((prev) =>
                prev
                  ? {
                      ...prev,
                      nodes: [
                        ...prev.nodes.filter((n) => n.node_id !== ev.result.node_id),
                        ev.result,
                      ],
                    }
                  : prev
              );
            } else if (ev.type === 'run_finished') {
              void finishWithResult(ev.result, true);
            }
          },
          onError: async (message) => {
            if (!sawEvent) {
              // Fallback to synchronous POST /run if SSE failed to connect
              try {
                const res = await api.runFlow(targetId);
                await finishWithResult(res);
                return;
              } catch (err) {
                const msg = err instanceof Error ? err.message : String(err);
                appendConsoleLogs([makeConsoleEntry('error', 'runner', `Run error: ${msg}`)]);
                pushToast('error', `Run error: ${msg}`);
              }
            } else {
              appendConsoleLogs([makeConsoleEntry('error', 'runner', `Run error: ${message}`)]);
              pushToast('error', `Run error: ${message}`);
            }
            setRunningNodeId(null);
            setRunning(false);
          },
          onDone: () => {},
        });
        return;
      }

      try {
        const res = await api.runFlow(targetId, isCurrentDraft ? currentYaml : undefined);
        await finishWithResult(res);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        appendConsoleLogs([makeConsoleEntry('error', 'runner', `Run error: ${msg}`)]);
        pushToast('error', `Run error: ${msg}`);
        setRunningNodeId(null);
        setRunning(false);
      }
    },
    [appendConsoleLogs, edges, loadRunsForFlow, nodes, parsedSpec, pushToast, running, saveState, selectedFlowId, yamlText]
  );

  const handleDeleteCurrentFlow = async () => {
    if (!selectedFlowId) return;
    if (!window.confirm('Delete this flow and its run history?')) return;
    try {
      await api.deleteFlow(selectedFlowId);
      pushToast('info', 'Flow deleted');
      setSelectedFlowId(null);
      await loadFlows();
    } catch (err) {
      pushToast('error', String(err));
    }
  };

  const handleDuplicateCurrentFlow = () => {
    if (!parsedSpec) return;
    const copyId = `${parsedSpec.id}-copy`;
    const next: FlowSpec = {
      ...parsedSpec,
      id: copyId,
      name: `${parsedSpec.name} (copy)`,
    };
    const nextYaml = dumpFlowYaml(next);
    setSelectedFlowId(null);
    setYamlText(nextYaml);
    setSavedYamlSnapshot('');
    pushToast('info', 'Duplicated flow — click Save to persist.');
  };

  const handleExportYaml = () => {
    const blob = new Blob([yamlText], { type: 'text/yaml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${parsedSpec?.id ?? 'flow'}.veriknot.yaml`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.isContentEditable;
      const mod = e.metaKey || e.ctrlKey;

      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
        return;
      }
      if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (saveState === 'unsaved' && yamlText !== savedYamlSnapshot) void handleSave();
        return;
      }
      if (mod && e.key === 'Enter') {
        e.preventDefault();
        void handleRun();
        return;
      }
      if (mod && e.key.toLowerCase() === 'z' && !inInput) {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'd' && selectedNodeId && !inInput) {
        e.preventDefault();
        handleDuplicateNode(selectedNodeId);
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedNodeId && !inInput) {
        e.preventDefault();
        handleDeleteNode(selectedNodeId);
        return;
      }
      if (e.key === 'Escape') {
        setPaletteOpen(false);
        setPickerTarget(null);
        setYamlModalOpen(false);
        setExpandedNodeId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handleDeleteNode,
    handleDuplicateNode,
    handleRedo,
    handleRun,
    handleSave,
    handleUndo,
    saveState,
    savedYamlSnapshot,
    selectedNodeId,
    yamlText,
  ]);

  // Right panel drag resize
  const startResizeRight = (e: React.MouseEvent) => {
    e.preventDefault();
    setResizingRight(true);
    const startX = e.clientX;
    const startW = rightWidth;
    const onMove = (ev: MouseEvent) => {
      const next = Math.min(560, Math.max(340, startW + (startX - ev.clientX)));
      setRightWidth(next);
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      setResizingRight(false);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const selectedNodeSpec = useMemo(
    () => parsedSpec?.nodes.find((n) => n.id === selectedNodeId) ?? null,
    [parsedSpec, selectedNodeId]
  );

  const expandedNodeSpec = useMemo(
    () => parsedSpec?.nodes.find((n) => n.id === expandedNodeId) ?? null,
    [parsedSpec, expandedNodeId]
  );

  const paletteActions = useMemo<PaletteAction[]>(() => {
    const list: PaletteAction[] = [
      { id: 'run', category: 'Action', label: 'Run current flow', shortcut: 'Ctrl Enter', run: () => void handleRun() },
      { id: 'save', category: 'Action', label: 'Save flow', shortcut: 'Ctrl S', run: () => void handleSave() },
      { id: 'tidy', category: 'Canvas', label: 'Tidy up layout', run: handleTidyUp },
      { id: 'add', category: 'Canvas', label: 'Add step', run: () => setPickerTarget({ kind: 'canvas' }) },
      { id: 'yaml', category: 'View', label: 'Edit as YAML', run: () => setYamlModalOpen(true) },
      { id: 'versions', category: 'View', label: 'Version history', run: () => setVersionHistoryOpen(true) },
      { id: 'runs', category: 'View', label: 'Open Runs tab', run: () => setActiveTab('runs') },
      {
        id: 'theme',
        category: 'View',
        label: theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme',
        run: () => setTheme((t) => (t === 'dark' ? 'light' : 'dark')),
      },
    ];
    for (const f of flows) {
      list.push({
        id: `flow-${f.id}`,
        category: 'Flow',
        label: f.name,
        run: () => selectStoredFlow(f),
      });
    }
    return list;
  }, [flows, handleRun, handleSave, handleTidyUp, selectStoredFlow, theme]);

  const handleUpdateFlowVars = (nextVars: Record<string, string>) => {
    if (!parsedSpec) return;
    const arrangeIdx = parsedSpec.nodes.findIndex((n) => n.type === 'arrange');
    if (arrangeIdx >= 0) {
      const nextNodes = parsedSpec.nodes.map((n, i) =>
        i === arrangeIdx ? { ...n, config: { ...n.config, vars: nextVars } } : n
      );
      updateSpec({ ...parsedSpec, nodes: nextNodes });
    } else {
      const newArrange: NodeSpec = {
        id: 'arrange_vars',
        name: 'Arrange variables',
        type: 'arrange',
        aaa_role: 'arrange',
        position: { x: 80, y: 192 },
        config: { vars: nextVars },
        assertions: [],
      };
      updateSpec({ ...parsedSpec, nodes: [newArrange, ...parsedSpec.nodes] });
    }
  };

  return (
    <VariableSuggestionsContext.Provider value={variableSuggestions}>
    <div
      className="vk-studio-shell flex h-screen flex-col overflow-hidden"
      style={{ background: 'var(--bg-canvas)', color: 'var(--text)' }}
    >
      <Header
        flowName={parsedSpec?.name ?? 'Untitled flow'}
        cronExpr={parsedSpec?.schedule?.cron}
        activeTab={activeTab}
        scheduleActive={scheduleActive}
        saveState={saveState}
        running={running}
        canRun={Boolean(parsedSpec && parsedSpec.nodes.length > 0 && !parseError && !viewingHistoricalRun)}
        lastRun={lastRunForHeader}
        canDelete={Boolean(selectedFlowId)}
        onRenameFlow={(nextName) => {
          if (parsedSpec) updateSpec({ ...parsedSpec, name: nextName });
        }}
        onTabChange={setActiveTab}
        onToggleActive={() => {
          const next = !scheduleActive;
          setScheduleActive(next);
          if (selectedFlowId) void handleSave(next);
        }}
        onRun={() => void handleRun()}
        onSave={() => void handleSave()}
        onOpenPalette={() => setPaletteOpen(true)}
        onEditYaml={() => setYamlModalOpen(true)}
        onOpenVersionHistory={() => setVersionHistoryOpen(true)}
        onOpenImport={() => setImportModalOpen(true)}
        onExportYaml={handleExportYaml}
        onDuplicateFlow={handleDuplicateCurrentFlow}
        onDeleteFlow={() => void handleDeleteCurrentFlow()}
      />

      {/* Historical Run Read-Only Banner */}
      {activeTab === 'editor' && viewingHistoricalRun && canvasRunOverlay && (
        <div
          className="flex items-center justify-between border-b px-4 py-1.5 text-[12px]"
          style={{
            background: 'var(--accent-soft)',
            borderColor: 'var(--accent)',
            color: 'var(--text)',
          }}
        >
          <span>
            Viewing run <code className="font-mono">{canvasRunOverlay.run_id.slice(0, 8)}</code>{' '}
            (read-only overlay)
          </span>
          <button
            type="button"
            onClick={() => {
              setViewingHistoricalRun(false);
              setCanvasRunOverlay(null);
            }}
            className="inline-flex items-center gap-1 font-semibold"
            style={{ color: 'var(--accent)' }}
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to editing
          </button>
        </div>
      )}

      <div className="vk-workspace-body flex flex-1 overflow-hidden">
        <FlowSidebar
          flows={flows}
          loading={loadingFlows}
          selectedFlowId={selectedFlowId}
          lastRunByFlow={lastRunByFlow}
          collapsed={sidebarCollapsed}
          theme={theme}
          onToggleCollapse={() => setSidebarCollapsed((v) => !v)}
          onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
          onSelectFlow={(f) => selectStoredFlow(f)}
          onNewFlow={() => {
            setSelectedFlowId(null);
            setScheduleActive(false);
            setYamlText(NEW_FLOW_TEMPLATE);
            setSavedYamlSnapshot(NEW_FLOW_TEMPLATE);
            setSelectedNodeId(null);
            setCanvasRunOverlay(null);
            setActiveTab('editor');
          }}
          onOpenTemplates={() => setTemplatesOpen(true)}
          onQuickRunFlow={(fid) => void handleRun(fid)}
        />

        {activeTab === 'editor' && (
          <>
            <main className="vk-editor-main flex flex-1 flex-col overflow-hidden">
              <div className="vk-canvas-stage relative flex-1 overflow-hidden">
              {parsedSpec && parsedSpec.nodes.length === 0 ? (
                /* Empty Canvas State */
                <div className="flex h-full items-center justify-center p-6">
                  <div
                    className="w-full max-w-md space-y-4 border p-6 text-center"
                    style={{
                      background: 'var(--surface-1)',
                      borderColor: 'var(--border)',
                      borderRadius: 'var(--radius-panel)',
                      boxShadow: 'var(--shadow-node)',
                    }}
                  >
                    <div className="space-y-1">
                      <h2 className="text-[15px] font-semibold" style={{ color: 'var(--text)' }}>
                        Start building your verification flow
                      </h2>
                      <p className="text-[13px]" style={{ color: 'var(--text-muted)' }}>
                        Chain Arrange, HTTP Request, and Assert steps to monitor endpoints on a schedule.
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => setPickerTarget({ kind: 'canvas' })}
                      className="vk-ghost-button inline-flex h-10 items-center gap-2 border border-transparent px-5 text-[13px] font-semibold"
                      style={{
                        background: 'transparent',
                        color: 'var(--text-muted)',
                        borderRadius: 'var(--radius-control)',
                      }}
                    >
                      <Plus className="h-4 w-4" /> Add first step
                    </button>

                    <div className="flex flex-wrap items-center justify-center gap-3 text-[12px]">
                      <button
                        type="button"
                        onClick={() => setYamlModalOpen(true)}
                        className="font-medium hover:underline"
                        style={{ color: 'var(--accent)' }}
                      >
                        or paste YAML
                      </button>
                      <span style={{ color: 'var(--border-strong)' }}>·</span>
                      <button
                        type="button"
                        onClick={() => setTemplatesOpen(true)}
                        className="font-medium hover:underline"
                        style={{ color: 'var(--accent)' }}
                      >
                        or browse templates
                      </button>
                      <span style={{ color: 'var(--border-strong)' }}>·</span>
                      <button
                        type="button"
                        onClick={() => setImportModalOpen(true)}
                        className="font-medium hover:underline"
                        style={{ color: 'var(--accent)' }}
                      >
                        import cURL / OpenAPI
                      </button>
                    </div>

                    <div
                      className="space-y-1 border p-2.5 text-left font-mono text-[11px]"
                      style={{
                        background: 'var(--surface-2)',
                        borderColor: 'var(--border)',
                        borderRadius: 'var(--radius-control)',
                        color: 'var(--text-muted)',
                      }}
                    >
                      <div className="flex items-center gap-1.5 font-sans text-[11px] font-medium">
                        <Terminal className="h-3.5 w-3.5" /> CLI quick start
                      </div>
                      <div style={{ color: 'var(--text)' }}>
                        veriknot run examples/http-health.veriknot.yaml
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <ReactFlow
                  nodes={nodes}
                  edges={edges}
                  nodeTypes={NODE_TYPES}
                  edgeTypes={EDGE_TYPES}
                  onNodesChange={onNodesChange}
                  onEdgesChange={onEdgesChange}
                  onNodeDragStop={() => {
                    if (parsedSpec && !viewingHistoricalRun) {
                      applyYamlChange(dumpFlowYaml(graphToFlowSpec(parsedSpec, nodes, edges)));
                    }
                  }}
                  onNodeClick={(_, node) => {
                    setSelectedNodeId(node.id);
                    setRightCollapsed(false);
                  }}
                  onPaneClick={() => setSelectedNodeId(null)}
                  onConnect={onConnect}
                  connectionRadius={44}
                  nodesDraggable={!canvasLocked && !viewingHistoricalRun}
                  nodesConnectable={!canvasLocked && !viewingHistoricalRun}
                  snapToGrid
                  snapGrid={[GRID_SNAP, GRID_SNAP]}
                  fitView
                  defaultViewport={{ x: 0, y: 0, zoom: 0.9 }}
                  fitViewOptions={{ padding: 0.3, minZoom: 0.25, maxZoom: 1.1 }}
                  minZoom={0.25}
                  maxZoom={1.1}
                  colorMode={theme}
                >
                  <Background
                    variant={BackgroundVariant.Dots}
                    color="var(--grid-dot)"
                    gap={GRID_SNAP * 2}
                    size={1}
                  />
                  {showMinimap && (
                    <MiniMap
                      position="bottom-right"
                      style={{ width: 132, height: 84 }}
                      nodeColor={(node) => {
                        const group = getNodeMeta((node as VeriKnotFlowNode).data.spec).group;
                        return group === 'Arrange'
                          ? 'var(--node-arrange)'
                          : group === 'Assert'
                          ? 'var(--node-assert)'
                          : 'var(--node-request)';
                      }}
                      nodeStrokeColor="var(--surface-1)"
                      maskColor="var(--minimap-mask)"
                    />
                  )}
                </ReactFlow>
              )}

              {parsedSpec && parsedSpec.nodes.length > 0 && (
                <div
                    className="vk-canvas-summary absolute left-4 top-4 flex items-center gap-2 border px-2.5 py-1.5"
                  style={{
                    zIndex: 'var(--z-controls)',
                    background: 'var(--surface-1)',
                    borderColor: 'var(--border)',
                    borderRadius: 'var(--radius-control)',
                    boxShadow: 'var(--shadow-node)',
                  }}
                >
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ background: scheduleActive ? 'var(--pass)' : 'var(--text-faint)' }}
                  />
                  <span className="text-[11px] font-semibold" style={{ color: 'var(--text)' }}>
                    {parsedSpec.nodes.length} steps
                  </span>
                  <span style={{ color: 'var(--border-strong)' }}>/</span>
                  <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {parsedSpec.edges.length} connections
                  </span>
                </div>
              )}

              <CanvasControls
                locked={canvasLocked}
                showMinimap={showMinimap}
                readOnly={viewingHistoricalRun}
                onZoomIn={() => rf.zoomIn()}
                onZoomOut={() => rf.zoomOut()}
                onFitView={() => rf.fitView({ padding: 0.3, minZoom: 0.25, maxZoom: 1.1 })}
                onTidyUp={handleTidyUp}
                onToggleLock={() => setCanvasLocked((v) => !v)}
                onToggleMinimap={() => setShowMinimap((v) => !v)}
                onOpenPicker={() => setPickerTarget({ kind: 'canvas' })}
              />

              {rightCollapsed && (
                <button
                  type="button"
                  onClick={() => setRightCollapsed(false)}
                  aria-label="Open inspector panel"
                  title="Open inspector"
                  className="absolute right-3 top-3 inline-flex h-8 w-8 items-center justify-center border"
                  style={{
                    zIndex: 'var(--z-controls)',
                    background: 'var(--surface-1)',
                    borderColor: 'var(--border)',
                    color: 'var(--text-muted)',
                    borderRadius: 'var(--radius-control)',
                    boxShadow: 'var(--shadow-node)',
                  }}
                >
                  <PanelRightOpen className="h-4 w-4" />
                </button>
              )}
              </div>

              <ExecutionConsole
                open={consoleOpen}
                running={running || Boolean(runningNodeId)}
                logs={consoleLogs}
                canViewRun={Boolean(canvasRunOverlay)}
                onToggleOpen={() => setConsoleOpen((v) => !v)}
                onClear={() => setConsoleLogs([])}
                onSelectNode={(nodeId) => {
                  setSelectedNodeId(nodeId);
                  setRightCollapsed(false);
                }}
                onViewRuns={() => {
                  if (canvasRunOverlay) setSelectedRun(canvasRunOverlay);
                  setActiveTab('runs');
                }}
              />
            </main>

            {/* Resizable & Collapsible Right Panel */}
            <div
              aria-hidden={rightCollapsed}
              inert={rightCollapsed}
              onTransitionEnd={(e) => {
                if (e.propertyName === 'width' && activeTab === 'editor') {
                  rf.fitView({ padding: 0.3, minZoom: 0.25, maxZoom: 1.1 });
                }
              }}
              className={`vk-inspector-panel relative flex shrink-0 overflow-hidden ${
                resizingRight
                  ? ''
                  : 'transition-[width,opacity] duration-200 ease-out motion-reduce:transition-none'
              }`}
              style={{
                width: rightCollapsed ? 0 : rightWidth,
                opacity: rightCollapsed ? 0 : 1,
                pointerEvents: rightCollapsed ? 'none' : 'auto',
              }}
            >
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label="Resize inspector panel"
                onMouseDown={startResizeRight}
                className="w-1 cursor-col-resize transition-colors hover:opacity-100"
                style={{ background: 'var(--border)' }}
              />
              <aside
                className="flex min-w-0 flex-1 flex-col overflow-hidden"
                style={{ background: 'var(--surface-1)' }}
              >
                {selectedNodeSpec ? (
                  <NodeInspector
                    node={selectedNodeSpec}
                    flowVars={flowVars}
                    runResult={canvasRunOverlay?.nodes.find((n) => n.node_id === selectedNodeSpec.id)}
                    onChange={(updated) => {
                      if (!parsedSpec) return;
                      updateSpec({
                        ...parsedSpec,
                        nodes: parsedSpec.nodes.map((n) => (n.id === updated.id ? updated : n)),
                      });
                    }}
                    onExpand={() => setExpandedNodeId(selectedNodeSpec.id)}
                    onClose={() => setSelectedNodeId(null)}
                  />
                ) : (
                  <div className="flex h-full flex-col">
                    <div
                      className="flex items-center justify-end border-b px-2 py-1.5"
                      style={{ borderColor: 'var(--border)' }}
                    >
                      <button
                        type="button"
                        onClick={() => setRightCollapsed(true)}
                        aria-label="Collapse right panel"
                        title="Collapse panel"
                        className="inline-flex h-7 w-7 items-center justify-center"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <PanelRightClose className="h-4 w-4" />
                      </button>
                    </div>
                    <div className="flex-1 overflow-y-auto">
                      <FlowSummaryPanel
                        spec={parsedSpec}
                        lastRun={runs[0] ?? null}
                        flowVars={flowVars}
                        onUpdateCron={(cron) => {
                          if (!parsedSpec) return;
                          updateSpec({
                            ...parsedSpec,
                            schedule: cron.trim()
                              ? { ...parsedSpec.schedule, cron }
                              : undefined,
                          });
                        }}
                        onUpdateFlowVars={handleUpdateFlowVars}
                        onOpenRuns={() => setActiveTab('runs')}
                      />
                    </div>
                  </div>
                )}
              </aside>
            </div>
          </>
        )}

        {activeTab === 'runs' && (
          <RunsView
            flowId={selectedFlowId}
            runs={runs}
            loading={loadingRuns}
            error={runsError}
            selectedRun={selectedRun}
            onSelectRun={async (runId) => {
              try {
                const detail = await api.getRun(runId);
                setSelectedRun(detail);
              } catch (err) {
                pushToast('error', String(err));
              }
            }}
            onRunFlow={() => void handleRun()}
            onRetryLoad={() => {
              if (selectedFlowId) void loadRunsForFlow(selectedFlowId);
            }}
            onShowOnCanvas={(run) => {
              setCanvasRunOverlay(run);
              setViewingHistoricalRun(true);
              setActiveTab('editor');
            }}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsView
            flowId={selectedFlowId}
            flows={flows}
            spec={parsedSpec}
            onChangeSpec={updateSpec}
            onOpenYaml={() => setYamlModalOpen(true)}
            onToast={pushToast}
          />
        )}
      </div>

      <NodePicker
        open={pickerTarget !== null}
        title={
          pickerTarget?.kind === 'port'
            ? `Add step on "${pickerTarget.port}" port`
            : pickerTarget?.kind === 'edge'
            ? 'Insert step on connection'
            : 'Add step'
        }
        onSelect={handleInsertNodeFromPicker}
        onClose={() => setPickerTarget(null)}
      />

      <YamlModal
        open={yamlModalOpen}
        value={yamlText}
        valid={Boolean(parsedSpec)}
        errorText={parseError}
        onChange={applyYamlChange}
        onClose={() => setYamlModalOpen(false)}
      />

      <VersionHistoryModal
        open={versionHistoryOpen}
        flowId={selectedFlowId}
        currentYaml={yamlText}
        onClose={() => setVersionHistoryOpen(false)}
        onRestored={(restored) => {
          setFlows((prev) => prev.map((f) => (f.id === restored.id ? restored : f)));
          setYamlText(restored.dsl_yaml);
          setSavedYamlSnapshot(restored.dsl_yaml);
          setSaveState('saved');
          setUndoStack([]);
          setRedoStack([]);
        }}
        onToast={pushToast}
      />

      <TemplateGalleryModal
        open={templatesOpen}
        onSelect={(tpl) => {
          try {
            const spec = parseFlowYaml(tpl.dsl_yaml);
            const existingIds = new Set(flows.map((f) => f.id));
            if (existingIds.has(spec.id)) {
              spec.id = `${spec.id}-${Math.floor(Date.now() / 1000) % 10000}`;
            }
            const nextYaml = dumpFlowYaml(spec);
            setSelectedFlowId(null);
            setScheduleActive(Boolean(spec.schedule?.cron));
            setYamlText(nextYaml);
            setSavedYamlSnapshot('');
            setSelectedNodeId(null);
            setCanvasRunOverlay(null);
            setActiveTab('editor');
            setTemplatesOpen(false);
            pushToast('info', `Template '${tpl.name}' loaded — click Save to persist.`);
          } catch (err) {
            pushToast('error', `Template error: ${err instanceof Error ? err.message : String(err)}`);
          }
        }}
        onClose={() => setTemplatesOpen(false)}
      />

      <ImportModal
        open={importModalOpen}
        onImported={(res) => {
          try {
            const spec = parseFlowYaml(res.dsl_yaml);
            const existingIds = new Set(flows.map((f) => f.id));
            if (existingIds.has(spec.id)) {
              spec.id = `${spec.id}-${Math.floor(Date.now() / 1000) % 10000}`;
            }
            const nextYaml = dumpFlowYaml(spec);
            setSelectedFlowId(null);
            setScheduleActive(false);
            setYamlText(nextYaml);
            setSavedYamlSnapshot('');
            setSelectedNodeId(null);
            setCanvasRunOverlay(null);
            setActiveTab('editor');
            setImportModalOpen(false);
            pushToast('info', `Imported '${spec.name}' — click Save to persist.`);
          } catch (err) {
            pushToast('error', `Import error: ${err instanceof Error ? err.message : String(err)}`);
          }
        }}
        onClose={() => setImportModalOpen(false)}
      />

      <NodeDetailModal
        node={expandedNodeSpec}
        flowVars={flowVars}
        lastRun={canvasRunOverlay ?? selectedRun}
        pinned={expandedNodeSpec ? Boolean(pinnedOutputs[expandedNodeSpec.id]) : false}
        onTogglePin={handleTogglePin}
        onCopyJsonPath={(expr) => pushToast('info', `Copied ${expr}`)}
        onChangeNode={(updated) => {
          if (!parsedSpec) return;
          updateSpec({
            ...parsedSpec,
            nodes: parsedSpec.nodes.map((n) => (n.id === updated.id ? updated : n)),
          });
        }}
        onClose={() => setExpandedNodeId(null)}
      />

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        actions={paletteActions}
      />

      <ToastStack
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </div>
    </VariableSuggestionsContext.Provider>
  );
}

export default function App() {
  return (
    <ReactFlowProvider>
      <StudioInner />
    </ReactFlowProvider>
  );
}
