import { describe, it, expect } from 'vitest';
import {
  buildFlowElements, associationIdOf, edgeLabel, edgeVisual, incidentsMentioning, layoutNodes, nodeCentreX, nodeKind, NODE_WIDTH, NODE_HEIGHT, chooseRowWidth, layoutBounds, filterIdentifiers,
} from './graph_layout';
import type { GraphData } from '../../types';

// Shape matches what GET /api/v1/graph returns for the seed scenario (two incidents share one UPI, one is isolated).
const graph: GraphData = {
  nodes: [
    { id: 'incident_1', type: 'incident', label: 'INC-0001', risk_band: 'HIGH', details: { incident_id: 1, title: 'A', risk_score: 60 } },
    { id: 'incident_2', type: 'incident', label: 'INC-0002', risk_band: 'HIGH', details: { incident_id: 2, title: 'B', risk_score: 60 } },
    { id: 'incident_3', type: 'incident', label: 'INC-0003', risk_band: 'LOW', details: { incident_id: 3, title: 'C', risk_score: 0 } },
    { id: 'entity_1', type: 'upi_handle', label: 've•••@okhdfcbank', details: { type: 'UPI_HANDLE' } },
    { id: 'entity_2', type: 'organisation', label: 'Central Bureau of Investigation', details: { type: 'ORGANISATION' } },
  ],
  edges: [
    { id: 'struct_1_1', source: 'incident_1', target: 'entity_1', type: 'structural' },
    { id: 'struct_2_1', source: 'incident_2', target: 'entity_1', type: 'structural' },
    { id: 'struct_1_2', source: 'incident_1', target: 'entity_2', type: 'structural' },
    { id: 'assoc_1', source: 'incident_1', target: 'incident_2', type: 'OBSERVED_MATCH', status: 'OBSERVED_MATCH', label: 'observed match', confidence: 0.75, explanation: 'x' },
  ],
};

describe('graph layout and edge semantics', () => {
  it('labels an observed match "observed match" and draws it solid in the observed-link theme colour', () => {
    const { edges } = buildFlowElements(graph);
    const assoc = edges.find(e => e.id === 'assoc_1')!;
    expect(assoc.label).toBe('observed match');
    expect(assoc.style?.stroke).toBe('rgb(var(--vg-link-observed))');
    expect(assoc.style?.strokeDasharray).toBeUndefined();
    expect(assoc.style?.strokeWidth).toBeLessThan(2.5);
  });

  it('never labels or styles an observed match as a campaign', () => {
    const { edges } = buildFlowElements(graph);
    for (const e of edges) expect(String(e.label ?? '').toLowerCase()).not.toContain('campaign');
  });

  it('keeps the unrelated incident without any association edge', () => {
    const { edges } = buildFlowElements(graph);
    const touching3 = edges.filter(e => e.source === 'incident_3' || e.target === 'incident_3');
    expect(touching3).toEqual([]);
  });

  it('has one distinct visual per association state (blueprint §12.5)', () => {
    const observed = edgeVisual('OBSERVED_MATCH');
    const candidate = edgeVisual('CANDIDATE_ASSOCIATION');
    const verified = edgeVisual('ANALYST_VERIFIED_ASSOCIATION');
    const disputed = edgeVisual('DISPUTED_ASSOCIATION');
    const rejected = edgeVisual('REJECTED_ASSOCIATION');
    expect(candidate.strokeDasharray).toBeTruthy();
    expect(disputed.strokeDasharray).toBeTruthy();
    expect(verified.strokeWidth).toBeGreaterThan(observed.strokeWidth);
    expect(rejected.opacity).toBeLessThan(1);
    expect(new Set([observed.stroke, candidate.stroke, verified.stroke, disputed.stroke, rejected.stroke]).size).toBe(5);
  });

  it('never relies on colour alone: candidate (dashed) and disputed (dotted) differ in line style too', () => {
    const candidate = edgeVisual('CANDIDATE_ASSOCIATION');
    const disputed = edgeVisual('DISPUTED_ASSOCIATION');
    expect(candidate.strokeDasharray).not.toBe(disputed.strokeDasharray);
    expect(edgeVisual('OBSERVED_MATCH').strokeDasharray).toBeUndefined();
    // Every colour is a theme variable, so it follows light and dark mode.
    for (const s of ['OBSERVED_MATCH', 'CANDIDATE_ASSOCIATION', 'ANALYST_VERIFIED_ASSOCIATION', 'DISPUTED_ASSOCIATION', 'REJECTED_ASSOCIATION', 'structural']) {
      expect(edgeVisual(s).stroke).toMatch(/^rgb\(var\(--vg-[a-z-]+\)\)$/);
    }
  });

  it('derives edge labels from status, including candidate similarity', () => {
    expect(edgeLabel({ id: 'assoc_2', source: 'a', target: 'b', type: 'CANDIDATE_ASSOCIATION', status: 'CANDIDATE_ASSOCIATION', similarity: 0.812 })).toBe('81%');
    expect(edgeLabel({ id: 'assoc_3', source: 'a', target: 'b', type: 'DISPUTED_ASSOCIATION', status: 'DISPUTED_ASSOCIATION' })).toContain('disputed');
  });

  it('parses association ids and ignores structural edges', () => {
    expect(associationIdOf(graph.edges[3])).toBe(1);
    expect(associationIdOf(graph.edges[0])).toBeNull();
  });

  it('filters association edges by status but keeps structural edges (or hides them on request)', () => {
    const none = buildFlowElements(graph, { status: 'CANDIDATE_ASSOCIATION', showStructural: true });
    expect(none.edges.filter(e => e.id.startsWith('assoc_'))).toHaveLength(0);
    expect(none.edges.filter(e => e.id.startsWith('struct_'))).toHaveLength(3);
    const hidden = buildFlowElements(graph, { status: 'ALL', showStructural: false });
    expect(hidden.edges.map(e => e.id)).toEqual(['assoc_1']);
  });

  it('places an identifier shared by two incidents above and between them, and a private one below its incident', () => {
    const nodes = layoutNodes(graph);
    const byId = Object.fromEntries(nodes.map(n => [n.id, n.position]));
    const cx = Object.fromEntries(nodes.map(n => [n.id, nodeCentreX(n)]));
    expect(byId.entity_1.y).toBeLessThan(byId.incident_1.y);
    expect(cx.entity_1).toBeCloseTo((cx.incident_1 + cx.incident_2) / 2);
    expect(byId.entity_2.y).toBeGreaterThan(byId.incident_1.y);
    expect(cx.entity_2).toBeCloseTo(cx.incident_1);
  });

  // A larger graph shaped like the hosted demo: four link clusters and one identifier shared across clusters.
  const big: GraphData = (() => {
    const nodes: GraphData['nodes'] = [];
    const edges: GraphData['edges'] = [];
    for (let i = 1; i <= 9; i++) nodes.push({ id: `incident_${i}`, type: 'incident', label: `INC-000${i}`, risk_band: 'HIGH', details: { incident_id: i } });
    [[1, 2], [1, 4], [3, 5], [6, 7], [8, 9]].forEach(([a, b], k) =>
      edges.push({ id: `assoc_${k + 1}`, source: `incident_${a}`, target: `incident_${b}`, type: 'OBSERVED_MATCH', status: 'OBSERVED_MATCH' }));
    const ent = (id: string, owners: number[], extra = 0) => {
      nodes.push({ id, type: 'upi_handle', label: id, details: {} });
      owners.forEach(o => edges.push({ id: `struct_${o}_${id}_${extra}`, source: `incident_${o}`, target: id, type: 'structural' }));
    };
    ent('entity_hub', [1, 2, 5, 8, 9]);
    ent('entity_a', [1, 2]); ent('entity_b', [1, 4]); ent('entity_c', [6, 7]);
    for (let i = 1; i <= 9; i++) { ent(`entity_p${i}a`, [i]); ent(`entity_p${i}b`, [i]); }
    return { nodes, edges };
  })();

  const overlaps = (nodes: ReturnType<typeof layoutNodes>) => {
    const box = (n: (typeof nodes)[number]) => {
      const w = n.data.kind === 'incident' ? NODE_WIDTH.incident : NODE_WIDTH.entity;
      const h = n.data.kind === 'incident' ? NODE_HEIGHT.incident : NODE_HEIGHT.entity;
      return { x1: n.position.x, x2: n.position.x + w, y1: n.position.y, y2: n.position.y + h };
    };
    const bad: string[] = [];
    for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
      const [a, b] = [box(nodes[i]), box(nodes[j])];
      if (a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2) bad.push(`${nodes[i].id}/${nodes[j].id}`);
    }
    return bad;
  };

  it('never overlaps two nodes, on a wide screen or on a phone', () => {
    expect(overlaps(layoutNodes(big))).toEqual([]);
    expect(overlaps(layoutNodes(big, { maxRowWidth: 600 }))).toEqual([]);
  });

  it('chooses rows that fit the canvas shape: a wide canvas gets fewer rows than a phone', () => {
    const wide = chooseRowWidth(big, 1100, 650);
    const phone = chooseRowWidth(big, 390, 700);
    expect(wide).toBeGreaterThan(phone);
    const bw = layoutBounds(layoutNodes(big, { maxRowWidth: wide }));
    const bp = layoutBounds(layoutNodes(big, { maxRowWidth: phone }));
    expect(bw.width / bw.height).toBeGreaterThan(bp.width / bp.height);
    expect(chooseRowWidth(big, 1100, 650)).toBe(wide);   // deterministic
  });

  it('keeps linked incidents together and wraps clusters onto rows on narrow screens', () => {
    const narrow = Object.fromEntries(layoutNodes(big, { maxRowWidth: 600 }).map(n => [n.id, n.position]));
    // same cluster -> same row; different clusters -> different rows when the row is narrow
    expect(narrow.incident_2.y).toBe(narrow.incident_1.y);
    expect(narrow.incident_4.y).toBe(narrow.incident_1.y);
    expect(narrow.incident_3.y).toBeGreaterThan(narrow.incident_1.y);
    expect(narrow.incident_6.y).toBeGreaterThan(narrow.incident_3.y);
    // the identifier shared across clusters sits above every incident
    const ys = Object.entries(narrow).filter(([id]) => id.startsWith('incident_')).map(([, p]) => p.y);
    expect(narrow.entity_hub.y).toBeLessThan(Math.min(...ys));
  });

  it('can show only identifiers shared by two or more incidents, or none, without dropping incidents or links', () => {
    const shared = filterIdentifiers(graph, 'shared');
    expect(shared.nodes.map(n => n.id)).toEqual(['incident_1', 'incident_2', 'incident_3', 'entity_1']);
    expect(shared.edges.map(e => e.id)).toEqual(['struct_1_1', 'struct_2_1', 'assoc_1']);
    const none = buildFlowElements(graph, { status: 'ALL', showStructural: true, identifiers: 'none' });
    expect(none.nodes.every(n => n.data.kind === 'incident')).toBe(true);
    expect(none.edges.map(e => e.id)).toEqual(['assoc_1']);
    expect(filterIdentifiers(graph, 'all')).toBe(graph);
  });

  it('is deterministic', () => {
    expect(layoutNodes(graph)).toEqual(layoutNodes(graph));
  });

  it('classifies node kinds and lists the incidents that mention an entity', () => {
    expect(nodeKind('UPI_HANDLE')).toBe('upi_handle');
    expect(nodeKind('mystery')).toBe('other');
    expect(incidentsMentioning(graph, 'entity_1').map(n => n.id).sort()).toEqual(['incident_1', 'incident_2']);
  });

  it('handles an empty graph', () => {
    expect(buildFlowElements({ nodes: [], edges: [] })).toEqual({ nodes: [], edges: [] });
  });
});
