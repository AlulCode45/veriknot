import { useCallback } from 'react';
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
import { Play, Code2, Activity } from 'lucide-react';

const initialNodes: Node[] = [
  {
    id: 'arrange-env',
    position: { x: 80, y: 160 },
    data: { label: 'Arrange: Load Env & Secrets' },
    style: {
      background: '#1e1b4b',
      color: '#e0e7ff',
      border: '1px solid #6366f1',
      borderRadius: 12,
      padding: 12,
      fontWeight: 600,
    },
  },
  {
    id: 'act-login',
    position: { x: 370, y: 160 },
    data: { label: 'Act: POST /api/login (Extract JWT)' },
    style: {
      background: '#0f172a',
      color: '#e2e8f0',
      border: '1px solid #3b82f6',
      borderRadius: 12,
      padding: 12,
      fontWeight: 600,
    },
  },
  {
    id: 'assert-me',
    position: { x: 700, y: 160 },
    data: { label: 'Assert: GET /api/me (Status 200 + Regex)' },
    style: {
      background: '#064e3b',
      color: '#d1fae5',
      border: '1px solid #10b981',
      borderRadius: 12,
      padding: 12,
      fontWeight: 600,
    },
  },
];

const initialEdges: Edge[] = [
  {
    id: 'e1-2',
    source: 'arrange-env',
    target: 'act-login',
    animated: true,
    style: { stroke: '#6366f1', strokeWidth: 2 },
  },
  {
    id: 'e2-3',
    source: 'act-login',
    target: 'assert-me',
    label: 'pass',
    animated: true,
    style: { stroke: '#10b981', strokeWidth: 2 },
  },
];

export default function App() {
  const [nodes, , onNodesChange] = useNodesState(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges);

  const onConnect = useCallback(
    (params: Connection) => setEdges((eds) => addEdge({ ...params, animated: true }, eds)),
    [setEdges]
  );

  return (
    <div className="flex h-screen flex-col bg-slate-950 text-slate-100">
      <header className="flex items-center justify-between border-b border-slate-800 px-5 py-3">
        <div className="flex items-center gap-3">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500 to-emerald-500 text-sm font-bold text-white">
            VK
          </span>
          <div>
            <h1 className="text-sm font-semibold tracking-tight">VeriKnot Studio</h1>
            <p className="text-xs text-slate-400">Hybrid AAA Flow &bull; */1 * * * *</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
          >
            <Code2 className="h-3.5 w-3.5" />
            YAML
          </button>
          <button
            type="button"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
          >
            <Activity className="h-3.5 w-3.5 text-emerald-400" />
            Runs
          </button>
          <button
            type="button"
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
          >
            <Play className="h-3.5 w-3.5" />
            Run Flow
          </button>
        </div>
      </header>

      <main className="flex-1">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          fitView
          colorMode="dark"
        >
          <Background color="#1e293b" gap={20} />
          <Controls />
          <MiniMap nodeColor="#6366f1" maskColor="rgba(2, 6, 23, 0.7)" />
        </ReactFlow>
      </main>
    </div>
  );
}
