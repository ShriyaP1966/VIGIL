import React from 'react';
import { Handle, Position, type NodeProps, type Node } from '@xyflow/react';
import { Building2, Globe, Link2, Mail, Phone, ShieldAlert, Wallet, CircleHelp } from 'lucide-react';
import { NODE_WIDTH, RISK_COLORS, type NodeKind, type VigilNodeData } from './graph_layout';
import { cssVar } from '../../theme/colors';

/** Blueprint §12.5: incident = square, phone = circle, email = hexagon, domain = diamond,
 * URL = rounded rectangle, payment handle = wallet, organisation = building. Border colour = risk band. */
const ICONS: Record<NodeKind, React.ComponentType<{ className?: string }>> = {
  incident: ShieldAlert,
  phone: Phone,
  upi_handle: Wallet,
  email: Mail,
  domain: Globe,
  url: Link2,
  organisation: Building2,
  other: CircleHelp,
};

const KIND_NAMES: Record<NodeKind, string> = {
  incident: 'Incident',
  phone: 'Phone',
  upi_handle: 'Payment handle',
  email: 'Email',
  domain: 'Domain',
  url: 'URL',
  organisation: 'Claimed organisation',
  other: 'Entity',
};

function shapeStyle(kind: NodeKind, borderColor: string, tint: string): React.CSSProperties {
  const base: React.CSSProperties = { borderColor, borderWidth: 2, borderStyle: 'solid' };
  switch (kind) {
    case 'phone':
    case 'upi_handle':
      return { ...base, borderRadius: '9999px' };
    case 'email':
      return { ...base, clipPath: 'polygon(25% 5%, 75% 5%, 100% 50%, 75% 95%, 25% 95%, 0 50%)', borderWidth: 0, background: tint };
    case 'domain':
      return { ...base, clipPath: 'polygon(50% 0, 100% 50%, 50% 100%, 0 50%)', borderWidth: 0, background: tint };
    case 'url':
    case 'organisation':
      return { ...base, borderRadius: '10px' };
    default:
      return { ...base, borderRadius: '4px' };
  }
}

export const VigilNode: React.FC<NodeProps<Node<VigilNodeData>>> = ({ data, selected }) => {
  const { kind, label, riskBand, graphNode } = data;
  const Icon = ICONS[kind];
  const isIncident = kind === 'incident';
  const borderToken = isIncident ? null : kind === 'other' ? 'node-other' : 'node-entity';
  const borderColor = isIncident ? RISK_COLORS[riskBand ?? 'LOW'] : cssVar(borderToken!);
  const tint = isIncident ? cssVar(`risk-${(riskBand ?? 'LOW').toLowerCase()}`, 0.2) : cssVar(borderToken!, 0.2);

  return (
    <div className="flex flex-col items-center gap-2" style={{ width: isIncident ? NODE_WIDTH.incident : NODE_WIDTH.entity }}>
      <Handle type="target" position={Position.Top} className="!bg-transparent !border-0" />
      <div
        className={`flex items-center justify-center bg-bg-card ${isIncident ? 'w-16 h-16' : 'w-12 h-12'} ${selected ? 'ring-4 ring-accent-primary/60' : ''}`}
        style={shapeStyle(kind, borderColor, tint)}
        aria-hidden="true"
      >
        <Icon className={isIncident ? 'w-7 h-7 text-text-primary' : 'w-6 h-6 text-text-secondary'} />
      </div>
      <div className="text-center leading-snug bg-bg-main/85 rounded px-1.5 py-0.5 max-w-full">
        <div className="text-[13px] uppercase tracking-wider font-mono text-text-muted">{KIND_NAMES[kind]}</div>
        <div
          title={label}
          className={`${isIncident ? 'text-[20px] leading-tight font-semibold text-text-primary' : 'text-[17px] leading-tight font-mono text-text-secondary'} line-clamp-2 break-words`}
        >
          {label}
        </div>
        {isIncident && graphNode.details?.risk_score !== undefined && (
          <div className="flex items-center justify-center gap-1.5 text-[15px] font-mono font-semibold" style={{ color: borderColor }}>
            <span className={`vg-blip ${riskBand === 'CRITICAL' || riskBand === 'HIGH' ? 'vg-blip-live' : ''}`} aria-hidden="true" />
            Risk {graphNode.details.risk_score} · {riskBand}
          </div>
        )}
      </div>
      <Handle type="source" position={Position.Bottom} className="!bg-transparent !border-0" />
      {/* Extra handles so links can arc above the incidents and identifier lines take the short way. */}
      <Handle id="top-out" type="source" position={Position.Top} className="!bg-transparent !border-0" />
      <Handle id="bottom-in" type="target" position={Position.Bottom} className="!bg-transparent !border-0" />
    </div>
  );
};
