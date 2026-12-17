import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ReactFlow, Background, Controls, getViewportForBounds, useReactFlow, type Edge, type Node } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { Network, Table, AlertCircle, RefreshCw } from 'lucide-react';
import { apiClient } from '../services/api/client';
import { GraphData, NodeInspectorInfo } from '../types';
import { VigilNode } from '../components/graph/VigilNode';
import {
  buildFlowElements,
  associationIdOf,
  edgeLabel,
  incidentsMentioning,
  isAssociationEdge,
  EDGE_COLORS,
  EDGE_DASH,
  chooseRowWidth,
  layoutBounds,
  filterIdentifiers,
  type IdentifierView,
  type VigilNodeData,
} from '../components/graph/graph_layout';
import { useTheme } from '../theme/theme';
import { cssVar } from '../theme/colors';

const nodeTypes = { vigil: VigilNode };

/** Below this canvas width the layout puts one link cluster per row and the view zooms in further. */
const COMPACT_WIDTH = 760;

type Rect = { x: number; y: number; width: number; height: number };

/** Fits the view to the laid-out graph whenever the layout or the canvas size changes. Never zooms out below a
 *  readable level: on a small screen the rest of the graph is a pan away.
 *  The bounds come from the layout (node sizes are fixed there). React Flow 12's own fitView() is not used after
 *  load: with controlled nodes and no onNodesChange it only queues a fit that a resize never resolves. */
const AutoFit: React.FC<{ bounds: Rect; compact: boolean; width: number; height: number }> = ({ bounds, compact, width, height }) => {
  const flow = useReactFlow();
  const key = `${bounds.x}:${bounds.y}:${bounds.width}:${bounds.height}`;
  useEffect(() => {
    if (width <= 0 || height <= 0 || bounds.width <= 0) return;
    const minZoom = compact ? 0.45 : 0.4;
    const vp = getViewportForBounds(bounds, width, height, minZoom, 1.1, compact ? 0.04 : 0.06);
    if (compact && vp.zoom <= minZoom + 1e-6) {
      // Too big to show whole at a readable size: show the top-left of the graph; the rest is a pan away.
      vp.y = 12 - bounds.y * vp.zoom;
      vp.x = 8 - bounds.x * vp.zoom;
    }
    const t = window.setTimeout(() => void flow.setViewport(vp, { duration: 0 }), 20);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flow, key, compact, width, height]);
  return null;
};

const STATUS_FILTERS = ['ALL', 'OBSERVED_MATCH', 'CANDIDATE_ASSOCIATION', 'DISPUTED_ASSOCIATION'] as const;
const FILTER_LABEL: Record<(typeof STATUS_FILTERS)[number], string> = {
  ALL: 'All', OBSERVED_MATCH: 'Observed', CANDIDATE_ASSOCIATION: 'Candidate', DISPUTED_ASSOCIATION: 'Disputed',
};

interface IntelligenceGraphProps {
  /** Changes after an analyst review so the graph re-reads the associations. */
  refreshKey: number;
  onInspectAssociation: (assocId: number) => void;
  onInspectNode: (info: NodeInspectorInfo) => void;
  onSelectIncident: (id: number) => void;
}

export const IntelligenceGraph: React.FC<IntelligenceGraphProps> = ({
  refreshKey,
  onInspectAssociation,
  onInspectNode,
  onSelectIncident,
}) => {
  const [graphData, setGraphData] = useState<GraphData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tableView, setTableView] = useState(false);
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [identifiers, setIdentifiers] = useState<IdentifierView>('shared');
  const showStructural = identifiers !== 'none';
  const { resolved: theme } = useTheme();
  const canvasRef = useRef<HTMLDivElement>(null);
  const [canvas, setCanvas] = useState({ w: 1200, h: 640 });
  const compact = canvas.w < COMPACT_WIDTH;

  // Track the canvas width so phones get a narrow layout (one cluster per row) and the view re-fits on resize.
  useEffect(() => {
    const el = canvasRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(entries => {
      const r = entries[0]?.contentRect;
      const [w, h] = [Math.round(r?.width ?? 0), Math.round(r?.height ?? 0)];
      if (w > 0 && h > 0) setCanvas(prev => (Math.abs(prev.w - w) > 24 || Math.abs(prev.h - h) > 24 ? { w, h } : prev));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setGraphData(await apiClient.getGraph());
    } catch (e: any) {
      setError(e?.message || 'Failed to load the graph.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load, refreshKey]);

  const { nodes, edges } = useMemo(
    () => (graphData
      ? buildFlowElements(graphData, { status: statusFilter, showStructural, identifiers }, { maxRowWidth: chooseRowWidth(filterIdentifiers(graphData, identifiers), canvas.w, canvas.h) })
      : { nodes: [], edges: [] }),
    [graphData, statusFilter, showStructural, identifiers, canvas]
  );

  const associationEdges = useMemo(
    () => (graphData?.edges ?? []).filter(isAssociationEdge)
      .filter(e => statusFilter === 'ALL' || (e.status ?? e.type) === statusFilter),
    [graphData, statusFilter]
  );

  const handleEdgeClick = (_: React.MouseEvent, edge: Edge) => {
    const id = (edge.data as { associationId?: number } | undefined)?.associationId;
    if (id != null) onInspectAssociation(id);
  };

  const handleNodeClick = (_: React.MouseEvent, node: Node) => {
    if (!graphData) return;
    const data = node.data as VigilNodeData;
    if (data.kind === 'incident') onInspectNode({ kind: 'incident', node: data.graphNode });
    else onInspectNode({ kind: 'entity', node: data.graphNode, mentionedBy: incidentsMentioning(graphData, node.id) });
  };

  const hasIncidents = (graphData?.nodes ?? []).some(n => n.type === 'incident');

  return (
    <div className="flex flex-col h-full min-h-[560px] bg-bg-main">
      {/* Toolbar: one compact row on desktop, wraps on phones */}
      <div className="bg-bg-sidebar border-b border-border-subtle flex flex-wrap items-center gap-x-4 gap-y-2 px-4 sm:px-6 py-2.5">
        <h1 className="flex items-center gap-2 text-sm font-semibold text-text-primary mr-auto sm:mr-0">
          <Network className="w-4 h-4 text-accent-primary" aria-hidden="true" />
          Intelligence Graph
        </h1>
        <div className="flex flex-wrap items-center gap-1.5 text-xs" role="group" aria-label="Filter association edges by status">
          <span className="text-text-secondary">Links:</span>
          {STATUS_FILTERS.map(t => (
            <button
              key={t}
              type="button"
              aria-pressed={statusFilter === t}
              onClick={() => setStatusFilter(t)}
              title={t === 'ALL' ? 'All association links' : t.replace(/_/g, ' ').toLowerCase()}
              className={`px-2.5 py-1 rounded text-[12px] font-mono transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-primary ${
                statusFilter === t
                  ? 'bg-accent-primary text-bg-main font-bold'
                  : 'bg-bg-card hover:bg-bg-elevated text-text-secondary border border-border-strong'
              }`}
            >
              {FILTER_LABEL[t]}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-1.5 text-xs text-text-secondary">
          Identifiers
          <select
            value={identifiers}
            onChange={e => setIdentifiers(e.target.value as IdentifierView)}
            className="bg-bg-card border border-border-strong rounded px-1.5 py-1 text-xs text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-primary"
          >
            <option value="shared">in 2+ incidents</option>
            <option value="all">all</option>
            <option value="none">hide</option>
          </select>
        </label>
        <button
          type="button"
          onClick={() => setTableView(v => !v)}
          className="sm:ml-auto flex items-center gap-1.5 bg-bg-card hover:bg-bg-elevated text-text-secondary px-3 py-1.5 rounded text-xs border border-border-strong transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-primary"
        >
          <Table className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{tableView ? 'Canvas view' : 'Table view'}</span>
        </button>
      </div>

      {/* Legend (wording required by blueprint §12.5). Each link type differs by line style and label, not only colour. */}
      <details open={!compact} key={compact ? 'c' : 'w'} className="bg-bg-elevated/40 border-b border-border-subtle px-4 sm:px-6 py-1.5 text-xs text-text-secondary group">
        <summary className="cursor-pointer select-none font-mono text-[11px] uppercase tracking-wider text-text-secondary py-0.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-primary rounded">
          What the lines mean{identifiers === 'shared' ? ' · identifiers seen in one incident only are hidden (see Identifiers)' : ''}
        </summary>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-1 pt-1 pb-0.5">
        <span className="flex items-center gap-2">
          <svg width="28" height="8" aria-hidden="true"><line x1="0" y1="4" x2="28" y2="4" stroke={EDGE_COLORS.OBSERVED_MATCH} strokeWidth="2.5" /></svg>
          <span><strong className="text-text-primary">Solid = identifier observed in both incidents.</strong> It is not proof of one campaign.</span>
        </span>
        <span className="flex items-center gap-2">
          <svg width="28" height="8" aria-hidden="true"><line x1="0" y1="4" x2="28" y2="4" stroke={EDGE_COLORS.CANDIDATE_ASSOCIATION} strokeWidth="2.5" strokeDasharray={EDGE_DASH.CANDIDATE_ASSOCIATION} /></svg>
          <span><strong className="text-text-primary">Dashed = candidate.</strong> Similar script, no shared identifier; the label is the similarity.</span>
        </span>
        <span className="flex items-center gap-2">
          <svg width="28" height="8" aria-hidden="true"><line x1="0" y1="4" x2="28" y2="4" stroke={EDGE_COLORS.DISPUTED_ASSOCIATION} strokeWidth="2.5" strokeDasharray={EDGE_DASH.DISPUTED_ASSOCIATION} strokeLinecap="round" /></svg>
          <span><strong className="text-text-primary">Dotted = disputed</strong> (by a counter-evidence rule or an analyst), labelled ⚠ disputed.</span>
        </span>
        <span className="flex items-center gap-2">
          <svg width="28" height="8" aria-hidden="true"><line x1="0" y1="4" x2="28" y2="4" stroke={EDGE_COLORS.ANALYST_VERIFIED_ASSOCIATION} strokeWidth="5" /></svg>
          <span><strong className="text-text-primary">Thick = accepted by an analyst</strong>, labelled ✓ analyst verified.</span>
        </span>
        </div>
      </details>

      {/* Body */}
      <div ref={canvasRef} className={`flex-1 relative min-h-[480px] ${compact ? 'min-h-[620px]' : ''}`}>
        {loading ? (
          <div className="h-full flex items-center justify-center text-sm font-mono text-text-muted animate-pulse" role="status">
            Loading graph…
          </div>
        ) : error ? (
          <div className="h-full flex flex-col items-center justify-center gap-3 p-8 text-center" role="alert">
            <AlertCircle className="w-6 h-6 text-risk-critical" aria-hidden="true" />
            <p className="text-sm text-text-secondary max-w-md">{error}</p>
            <button
              type="button"
              onClick={() => void load()}
              className="flex items-center gap-1.5 text-xs bg-bg-card border border-border-subtle px-3 py-1.5 rounded text-text-primary hover:bg-bg-elevated"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" /> Retry
            </button>
          </div>
        ) : !hasIncidents ? (
          <div className="h-full flex items-center justify-center p-8 text-sm text-text-muted text-center">
            No incidents yet. Create an investigation to see identifiers and observed matches here.
          </div>
        ) : tableView ? (
          <div className="p-3 sm:p-6 overflow-auto h-full">
            <div className="bg-bg-card border border-border-subtle rounded-lg overflow-x-auto max-w-6xl mx-auto">
              <table className="w-full text-left text-xs">
                <caption className="sr-only">Association links between incidents</caption>
                <thead className="bg-bg-elevated text-text-muted uppercase font-mono text-[10px] border-b border-border-subtle">
                  <tr>
                    <th scope="col" className="p-3">Status</th>
                    <th scope="col" className="p-3">Incidents</th>
                    <th scope="col" className="p-3">Label</th>
                    <th scope="col" className="p-3">Confidence</th>
                    <th scope="col" className="p-3">Why this link exists</th>
                    <th scope="col" className="p-3 text-right">Inspect</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle">
                  {associationEdges.length === 0 && (
                    <tr><td colSpan={6} className="p-4 text-center text-text-muted">No association links match this filter.</td></tr>
                  )}
                  {associationEdges.map(edge => {
                    const id = associationIdOf(edge);
                    return (
                      <tr key={edge.id} className="hover:bg-bg-elevated/30">
                        <td className="p-3 font-mono text-accent-primary">{(edge.status ?? edge.type).replace(/_/g, ' ')}</td>
                        <td className="p-3 font-mono text-text-primary">
                          {edge.source.replace('incident_', 'INC-')} ↔ {edge.target.replace('incident_', 'INC-')}
                        </td>
                        <td className="p-3 text-text-secondary">{edgeLabel(edge)}</td>
                        <td className="p-3 font-mono text-text-secondary">
                          {edge.confidence != null ? `${Math.round(edge.confidence * 100)}%` : '—'}
                        </td>
                        <td className="p-3 text-text-secondary">{edge.explanation}</td>
                        <td className="p-3 text-right">
                          {id != null && (
                            <button
                              type="button"
                              onClick={() => onInspectAssociation(id)}
                              className="text-accent-primary hover:underline font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-primary rounded"
                            >
                              Inspect
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <div className="px-3 py-2 border-t border-border-subtle text-[11px] text-text-muted">
                Incidents without an association link are shown on the canvas view and on the Overview page.
              </div>
            </div>
          </div>
        ) : (
          <>
            <div className="absolute inset-0 vg-range-rings pointer-events-none" aria-hidden="true" />
            <ReactFlow
              nodes={nodes}
              edges={edges}
              nodeTypes={nodeTypes}
              onEdgeClick={handleEdgeClick}
              onNodeClick={handleNodeClick}
              onNodeDoubleClick={(_, node) => {
                const data = node.data as VigilNodeData;
                if (data.kind === 'incident') onSelectIncident(data.graphNode.details.incident_id);
              }}
              fitView
              fitViewOptions={{ padding: 0.12, maxZoom: 1.15 }}
              minZoom={0.2}
              maxZoom={2}
              style={{ background: 'transparent' }}
              nodesConnectable={false}
              colorMode={theme}
              proOptions={{ hideAttribution: true }}
              aria-label="Intelligence graph. Click a node or link to inspect it; use Table view for a keyboard-friendly list."
            >
              <Background gap={28} size={1.5} color={cssVar('grid')} />
              <Controls showInteractive={false} />
              <AutoFit bounds={layoutBounds(nodes)} compact={compact} width={canvas.w} height={canvas.h} />
            </ReactFlow>
            <p className="absolute bottom-3 right-4 left-16 sm:left-auto text-[12px] text-text-secondary bg-bg-main/90 px-2 py-1 rounded pointer-events-none text-right">
              {compact
                ? 'Drag to pan, pinch to zoom · tap a link or node to inspect · Table view lists every link'
                : 'Click a link or node to inspect · double-click an incident to open it'}
            </p>
          </>
        )}
      </div>
    </div>
  );
};
