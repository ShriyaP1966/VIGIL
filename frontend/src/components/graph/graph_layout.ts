import type { Edge, Node } from '@xyflow/react';
import type { AssociationStatus, GraphData, GraphEdge, GraphNode, RiskBand } from '../../types';
import { cssVar } from '../../theme/colors';

/** Blueprint §12.5 graph semantics, implemented as pure functions so they can be unit-tested. */

export type NodeKind = 'incident' | 'phone' | 'upi_handle' | 'email' | 'domain' | 'url' | 'organisation' | 'other';

export interface VigilNodeData extends Record<string, unknown> {
  kind: NodeKind;
  label: string;
  riskBand?: RiskBand;
  graphNode: GraphNode;
}

/** Theme-aware colours (CSS variables from src/index.css): they follow the light / dark theme. */
export const RISK_COLORS: Record<RiskBand, string> = {
  LOW: cssVar('risk-low'),
  ELEVATED: cssVar('risk-elevated'),
  HIGH: cssVar('risk-high'),
  CRITICAL: cssVar('risk-critical'),
};

export const EDGE_COLORS = {
  structural: cssVar('link-structural'),
  OBSERVED_MATCH: cssVar('link-observed'),
  CANDIDATE_ASSOCIATION: cssVar('link-candidate'),
  ANALYST_VERIFIED_ASSOCIATION: cssVar('link-verified'),
  DISPUTED_ASSOCIATION: cssVar('link-disputed'),
  REJECTED_ASSOCIATION: cssVar('link-rejected'),
} as const;

/** Line styles. Colour is never the only cue: each status also has its own dash pattern and a text label. */
export const EDGE_DASH = {
  CANDIDATE_ASSOCIATION: '8 5',   // dashed
  DISPUTED_ASSOCIATION: '2 5',    // dotted
} as const;

const KINDS: NodeKind[] = ['incident', 'phone', 'upi_handle', 'email', 'domain', 'url', 'organisation'];

export function nodeKind(type: string): NodeKind {
  const t = type.toLowerCase();
  return (KINDS as string[]).includes(t) ? (t as NodeKind) : 'other';
}

export function isAssociationEdge(edge: GraphEdge): boolean {
  return edge.id.startsWith('assoc_');
}

export function associationIdOf(edge: GraphEdge): number | null {
  if (!isAssociationEdge(edge)) return null;
  const n = parseInt(edge.id.slice('assoc_'.length), 10);
  return Number.isNaN(n) ? null : n;
}

/** Label shown on an association edge, derived from its status (never from invented data). */
export function edgeLabel(edge: GraphEdge): string {
  switch (edge.status ?? edge.type) {
    case 'OBSERVED_MATCH':
      return 'observed match';
    case 'CANDIDATE_ASSOCIATION':
      return edge.similarity != null ? `${Math.round(edge.similarity * 100)}%` : 'candidate';
    case 'ANALYST_VERIFIED_ASSOCIATION':
      return '✓ analyst verified';
    case 'DISPUTED_ASSOCIATION':
      return '⚠ disputed';
    case 'REJECTED_ASSOCIATION':
      return 'rejected';
    default:
      return edge.label ?? '';
  }
}

export interface EdgeVisual {
  stroke: string;
  strokeWidth: number;
  strokeDasharray?: string;
  opacity?: number;
}

/** Visual style per association state: solid lime / dashed amber / thick mint / dotted red / faded grey. */
export function edgeVisual(status: string): EdgeVisual {
  switch (status as AssociationStatus | 'structural') {
    case 'OBSERVED_MATCH':
      return { stroke: EDGE_COLORS.OBSERVED_MATCH, strokeWidth: 2 };
    case 'CANDIDATE_ASSOCIATION':
      return { stroke: EDGE_COLORS.CANDIDATE_ASSOCIATION, strokeWidth: 2, strokeDasharray: EDGE_DASH.CANDIDATE_ASSOCIATION };
    case 'ANALYST_VERIFIED_ASSOCIATION':
      return { stroke: EDGE_COLORS.ANALYST_VERIFIED_ASSOCIATION, strokeWidth: 4 };
    case 'DISPUTED_ASSOCIATION':
      return { stroke: EDGE_COLORS.DISPUTED_ASSOCIATION, strokeWidth: 2.25, strokeDasharray: EDGE_DASH.DISPUTED_ASSOCIATION };
    case 'REJECTED_ASSOCIATION':
      return { stroke: EDGE_COLORS.REJECTED_ASSOCIATION, strokeWidth: 1, opacity: 0.35 };
    default:
      return { stroke: EDGE_COLORS.structural, strokeWidth: 1.25 };
  }
}

/** Rendered node sizes (VigilNode uses the same widths; labels are clamped to two lines so heights are bounded). */
export const NODE_WIDTH = { incident: 260, entity: 200 } as const;
export const NODE_HEIGHT = { incident: 170, entity: 120 } as const;

export interface LayoutOptions {
  /** Width (flow units) after which link clusters wrap onto a new row. Small values give one cluster per row. */
  maxRowWidth?: number;
}

const X_STEP = NODE_WIDTH.incident + 80;              // between incidents of one cluster
const CLUSTER_GAP = 150;                               // between clusters on one row
const ROW_GAP = 110;                                   // between rows of clusters
const SHARED_DY = -(NODE_HEIGHT.entity + 60);          // identifiers shared inside a cluster sit above it
const PRIVATE_DY = NODE_HEIGHT.incident + 45;          // identifiers of one incident sit below it
const STACK_DY = NODE_HEIGHT.entity + 18;              // between one incident's own identifiers
const HUB_GAP = 90;                                    // identifiers shared ACROSS clusters: a band on top
const INCIDENT_H = NODE_HEIGHT.incident;
const ENTITY_H = NODE_HEIGHT.entity;

const incidentNumber = (n: GraphNode) => Number(n.details?.incident_id ?? 0);

/** Sort by preferred centre and push each item right until it clears the previous one (no overlaps in a band). */
function spreadApart<T extends { id: string; cx: number }>(items: T[]): T[] {
  const out = items.map(i => ({ ...i })).sort((a, b) => a.cx - b.cx || a.id.localeCompare(b.id));
  for (let i = 1; i < out.length; i++) out[i].cx = Math.max(out[i].cx, out[i - 1].cx + NODE_WIDTH.entity + 40);
  return out;
}

/**
 * Deterministic, readable layout.
 * 1. Incidents joined by association links form a cluster (connected components); each cluster is laid out as a
 *    row of incidents with identifiers shared inside it above, centred over the incidents that mention them, and
 *    each incident's own identifiers stacked below it (stacking never collides with a neighbour).
 * 2. Clusters are placed left to right and wrap onto a new row past `maxRowWidth` (one cluster per row on phones).
 * 3. Identifiers shared by incidents of DIFFERENT clusters sit in a band on top, near the middle of their incidents.
 */
export function layoutNodes(graph: GraphData, options: LayoutOptions = {}): Node<VigilNodeData>[] {
  const maxRowWidth = options.maxRowWidth ?? 1900;
  const incidents = graph.nodes.filter(n => n.type === 'incident').sort((a, b) => incidentNumber(a) - incidentNumber(b));
  const incidentIds = new Set(incidents.map(n => n.id));

  // entity id -> incident ids that mention it
  const mentionedBy = new Map<string, string[]>();
  for (const e of graph.edges) {
    if (e.type !== 'structural') continue;
    const list = mentionedBy.get(e.target) ?? [];
    if (!list.includes(e.source)) list.push(e.source);
    mentionedBy.set(e.target, list);
  }

  // Clusters: union-find over association edges between incidents.
  const parent = new Map(incidents.map(n => [n.id, n.id]));
  const find = (x: string): string => { const p = parent.get(x)!; if (p === x) return x; const r = find(p); parent.set(x, r); return r; };
  for (const e of graph.edges) {
    if (!isAssociationEdge(e) || !incidentIds.has(e.source) || !incidentIds.has(e.target)) continue;
    const [ra, rb] = [find(e.source), find(e.target)];
    if (ra !== rb) parent.set(ra > rb ? ra : rb, ra > rb ? rb : ra);
  }
  const clusters: GraphNode[][] = [];
  const clusterOf = new Map<string, number>();
  for (const n of incidents) {
    const root = find(n.id);
    let idx = clusters.findIndex(c => find(c[0].id) === root);
    if (idx < 0) { idx = clusters.length; clusters.push([]); }
    clusters[idx].push(n);
    clusterOf.set(n.id, idx);
  }

  const entities = graph.nodes.filter(n => n.type !== 'incident').sort((a, b) => a.id.localeCompare(b.id));
  const ownersOf = (id: string) => (mentionedBy.get(id) ?? []).filter(o => incidentIds.has(o));

  // Lay out each cluster in local coordinates (x = node centre, y = node top), then measure it.
  type Local = { id: string; cx: number; y: number; h: number };
  const local: Local[][] = clusters.map(() => []);
  const localX = new Map<string, number>();
  clusters.forEach((c, ci) => c.forEach((n, i) => {
    localX.set(n.id, i * X_STEP);
    local[ci].push({ id: n.id, cx: i * X_STEP, y: 0, h: INCIDENT_H });
  }));
  const hubs: GraphNode[] = [];
  const orphans: GraphNode[] = [];
  const shared: Array<Array<{ id: string; cx: number }>> = clusters.map(() => []);
  const privateSlots = new Map<string, number>();
  for (const n of entities) {
    const owners = ownersOf(n.id);
    const cl = [...new Set(owners.map(o => clusterOf.get(o)!))];
    if (owners.length === 0) { orphans.push(n); continue; }
    if (cl.length > 1) { hubs.push(n); continue; }
    const ci = cl[0];
    if (owners.length >= 2) {
      shared[ci].push({ id: n.id, cx: owners.reduce((a, o) => a + localX.get(o)!, 0) / owners.length });
    } else {
      const slot = privateSlots.get(owners[0]) ?? 0;
      privateSlots.set(owners[0], slot + 1);
      local[ci].push({ id: n.id, cx: localX.get(owners[0])!, y: PRIVATE_DY + slot * STACK_DY, h: ENTITY_H });
    }
  }
  // Shared identifiers of a cluster: one band above it, near the middle of their incidents, pushed apart.
  shared.forEach((items, ci) => {
    for (const it of spreadApart(items)) local[ci].push({ id: it.id, cx: it.cx, y: SHARED_DY, h: ENTITY_H });
  });

  // Pack clusters into rows.
  const centre = new Map<string, { cx: number; y: number }>();
  let rowX = 0; let rowTop = 0; let rowBottom = 0; let first = true;
  clusters.forEach((_, ci) => {
    const items = local[ci];
    const minX = Math.min(...items.map(i => i.cx));
    const maxX = Math.max(...items.map(i => i.cx));
    const minY = Math.min(...items.map(i => i.y));
    const maxY = Math.max(...items.map(i => i.y + i.h));
    const width = maxX - minX + NODE_WIDTH.incident;
    if (!first && rowX + width > maxRowWidth) { rowX = 0; rowTop = rowBottom + ROW_GAP; rowBottom = rowTop; }
    const dx = rowX - minX + NODE_WIDTH.incident / 2;
    const dy = rowTop - minY;
    for (const i of items) centre.set(i.id, { cx: i.cx + dx, y: i.y + dy });
    rowBottom = Math.max(rowBottom, rowTop + (maxY - minY));
    rowX += width + CLUSTER_GAP;
    first = false;
  });

  // Cross-cluster identifiers: a band on top, near the mean x of their incidents, pushed apart so none overlap.
  const hubY = -(HUB_GAP + ENTITY_H);
  const hubPos = spreadApart(hubs.map(n => {
    const xs = ownersOf(n.id).map(o => centre.get(o)!.cx);
    return { id: n.id, cx: xs.reduce((a, b) => a + b, 0) / xs.length };
  }));
  for (const h of hubPos) centre.set(h.id, { cx: h.cx, y: hubY });
  orphans.forEach((n, i) => centre.set(n.id, { cx: -NODE_WIDTH.incident - i * (NODE_WIDTH.entity + 40), y: hubY }));

  const result: Node<VigilNodeData>[] = [];
  for (const n of incidents) {
    const c = centre.get(n.id)!;
    result.push({
      id: n.id,
      type: 'vigil',
      position: { x: c.cx - NODE_WIDTH.incident / 2, y: c.y },
      data: { kind: 'incident', label: n.label, riskBand: n.risk_band, graphNode: n },
    });
  }
  for (const n of entities) {
    const c = centre.get(n.id)!;
    result.push({
      id: n.id,
      type: 'vigil',
      position: { x: c.cx - NODE_WIDTH.entity / 2, y: c.y },
      data: { kind: nodeKind(n.type), label: n.label, graphNode: n },
    });
  }
  return result;
}

/** Bounding box of a layout (flow units). */
export function layoutBounds(nodes: Node<VigilNodeData>[]): { x: number; y: number; width: number; height: number } {
  if (nodes.length === 0) return { x: 0, y: 0, width: 0, height: 0 };
  let [x1, y1, x2, y2] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const n of nodes) {
    const inc = n.data.kind === 'incident';
    x1 = Math.min(x1, n.position.x); y1 = Math.min(y1, n.position.y);
    x2 = Math.max(x2, n.position.x + (inc ? NODE_WIDTH.incident : NODE_WIDTH.entity));
    y2 = Math.max(y2, n.position.y + (inc ? NODE_HEIGHT.incident : NODE_HEIGHT.entity));
  }
  return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
}

const ROW_WIDTH_CANDIDATES = [600, 900, 1200, 1500, 1800, 2200, 2700, 3300, 4000, 5000, 8000];

/**
 * The row width whose layout fits the canvas at the largest zoom, i.e. the most readable text when the whole graph
 * is shown (a wide canvas gets few long rows, a phone gets one cluster per row). Deterministic.
 */
export function chooseRowWidth(graph: GraphData, canvasWidth: number, canvasHeight: number): number {
  let best = ROW_WIDTH_CANDIDATES[0];
  let bestZoom = -1;
  for (const w of ROW_WIDTH_CANDIDATES) {
    const b = layoutBounds(layoutNodes(graph, { maxRowWidth: w }));
    if (b.width === 0) return w;
    const zoom = Math.min(canvasWidth / b.width, canvasHeight / b.height);
    if (zoom > bestZoom + 1e-9) { bestZoom = zoom; best = w; }
  }
  return best;
}

/** Horizontal centre of a laid-out node (positions are top-left corners). */
export function nodeCentreX(node: Node<VigilNodeData>): number {
  return node.position.x + (node.data.kind === 'incident' ? NODE_WIDTH.incident : NODE_WIDTH.entity) / 2;
}

export type IdentifierView = 'shared' | 'all' | 'none';

export interface FlowFilter {
  /** Association status to keep, or 'ALL'. Structural edges are always kept. */
  status: string;
  showStructural: boolean;
  /** Which identifier nodes to draw: those in 2+ incidents (default), all, or none. */
  identifiers?: IdentifierView;
}

/** The graph with identifier nodes filtered: 'shared' keeps identifiers mentioned by two or more incidents. */
export function filterIdentifiers(graph: GraphData, view: IdentifierView = 'all'): GraphData {
  if (view === 'all') return graph;
  const owners = new Map<string, Set<string>>();
  for (const e of graph.edges) {
    if (e.type !== 'structural') continue;
    if (!owners.has(e.target)) owners.set(e.target, new Set());
    owners.get(e.target)!.add(e.source);
  }
  const keep = (n: GraphNode) => n.type === 'incident' || (view === 'shared' && (owners.get(n.id)?.size ?? 0) >= 2);
  const nodes = graph.nodes.filter(keep);
  const ids = new Set(nodes.map(n => n.id));
  return { nodes, edges: graph.edges.filter(e => ids.has(e.source) && ids.has(e.target)) };
}

export function buildFlowElements(
  graph: GraphData,
  filter: FlowFilter = { status: 'ALL', showStructural: true },
  layout: LayoutOptions = {},
): { nodes: Node<VigilNodeData>[]; edges: Edge[] } {
  graph = filterIdentifiers(graph, filter.identifiers ?? 'all');
  const nodes = layoutNodes(graph, layout);
  const y = new Map(nodes.map(n => [n.id, n.position.y]));
  const edges: Edge[] = [];
  for (const e of graph.edges) {
    const assoc = isAssociationEdge(e);
    if (!assoc) {
      if (!filter.showStructural) continue;
      // An identifier above its incident is reached from the incident's top, one below from its bottom.
      const above = (y.get(e.target) ?? 0) < (y.get(e.source) ?? 0);
      edges.push({
        id: e.id,
        source: e.source,
        target: e.target,
        ...(above ? { sourceHandle: 'top-out', targetHandle: 'bottom-in' } : {}),
        style: edgeVisual('structural'),
        selectable: false,
        focusable: false,
      });
      continue;
    }
    const status = e.status ?? e.type;
    if (filter.status !== 'ALL' && status !== filter.status) continue;
    edges.push({
      id: e.id,
      source: e.source,
      target: e.target,
      // Links between incidents arc above them (top to top) and are drawn over the nodes, so the line and its
      // label are never hidden behind a node.
      sourceHandle: 'top-out',
      zIndex: 5,
      label: edgeLabel(e),
      style: edgeVisual(status),
      labelStyle: { fill: cssVar('text-primary'), fontSize: 13, fontWeight: 600, fontFamily: 'JetBrains Mono, monospace' },
      labelBgStyle: { fill: cssVar('bg-card'), fillOpacity: 0.95, stroke: EDGE_COLORS[status as keyof typeof EDGE_COLORS] ?? EDGE_COLORS.structural, strokeWidth: 1 },
      labelBgPadding: [8, 4],
      labelBgBorderRadius: 4,
      interactionWidth: 24,
      focusable: true,
      ariaLabel: `${status.replace(/_/g, ' ').toLowerCase()} between ${e.source.replace('incident_', 'incident ')} and ${e.target.replace('incident_', 'incident ')}. Press Enter to inspect.`,
      data: { status, associationId: associationIdOf(e) },
    });
  }
  return { nodes, edges };
}

/** Plain-language list of the incidents that mention an entity node, for the node inspector. */
export function incidentsMentioning(graph: GraphData, entityNodeId: string): GraphNode[] {
  const ids = new Set(graph.edges.filter(e => e.type === 'structural' && e.target === entityNodeId).map(e => e.source));
  return graph.nodes.filter(n => ids.has(n.id));
}
