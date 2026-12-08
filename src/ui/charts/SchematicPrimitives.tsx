import {
  schematicValueClass,
  type ModelSchematicSpec,
  type SchematicEliminationSpec,
  type SchematicInputSpec,
} from './modelSchematic';

export interface SchematicMarkerIds {
  readonly input: string;
  readonly exchange: string;
  readonly elim: string;
  readonly mm: string;
}

export function IvInputArrow({
  input,
  arrowStartX,
  arrowEndX,
  y,
  labelCenterX,
  markerId,
}: {
  readonly input: SchematicInputSpec;
  readonly arrowStartX: number;
  readonly arrowEndX: number;
  readonly y: number;
  readonly labelCenterX: number;
  readonly markerId: string;
}) {
  const isInfusion = input.kind === 'iv-infusion';
  return (
    <g className="pk-schematic-input" data-input-kind={input.kind}>
      <text x={labelCenterX} y={y - 24} textAnchor="middle" className="pk-schematic-input-title">
        {input.label}
      </text>
      <text x={labelCenterX} y={y - 6} textAnchor="middle" className="pk-schematic-mono-strong">
        {input.badge}
      </text>
      <text x={labelCenterX} y={y + 12} textAnchor="middle" className="pk-schematic-subtitle">
        {input.detail}
      </text>

      {isInfusion ? (
        <>
          <line
            x1={arrowStartX}
            y1={y - 3}
            x2={arrowEndX - 10}
            y2={y - 3}
            className="pk-schematic-arrow pk-schematic-arrow-input"
          />
          <line
            x1={arrowStartX}
            y1={y + 3}
            x2={arrowEndX - 10}
            y2={y + 3}
            className="pk-schematic-arrow pk-schematic-arrow-input"
          />
          <line
            x1={arrowEndX - 12}
            y1={y}
            x2={arrowEndX}
            y2={y}
            className="pk-schematic-arrow pk-schematic-arrow-input"
            markerEnd={`url(#${markerId})`}
          />
        </>
      ) : (
        <>
          <line
            x1={arrowStartX}
            y1={y - 10}
            x2={arrowStartX}
            y2={y + 10}
            className="pk-schematic-arrow pk-schematic-arrow-input"
          />
          <line
            x1={arrowStartX}
            y1={y}
            x2={arrowEndX}
            y2={y}
            className="pk-schematic-arrow pk-schematic-arrow-input"
            markerEnd={`url(#${markerId})`}
          />
        </>
      )}
    </g>
  );
}

export function CompartmentBox({
  x,
  y,
  width,
  height,
  indexLabel,
  title,
  primaryText,
  primaryWarn,
  subtitle,
  variant,
}: {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly indexLabel: string;
  readonly title: string;
  readonly primaryText: string;
  readonly primaryWarn?: boolean;
  readonly subtitle: string;
  readonly variant: 'central' | 'peripheral' | 'depot';
}) {
  const centerX = x + width / 2;
  return (
    <g className={`pk-schematic-compartment pk-schematic-compartment-${variant}`}>
      <rect
        x={x}
        y={y}
        width={width}
        height={height}
        rx={14}
        className={`pk-schematic-box pk-schematic-box-${variant}`}
      />
      <circle
        cx={x + 22}
        cy={y + 22}
        r={10}
        className={`pk-schematic-badge pk-schematic-badge-${variant}`}
      />
      <text
        x={x + 22}
        y={y + 26}
        textAnchor="middle"
        className={`pk-schematic-badge-text pk-schematic-badge-text-${variant}`}
      >
        {indexLabel}
      </text>
      <text x={x + 40} y={y + 26} className="pk-schematic-box-title">
        {title}
      </text>
      <line
        x1={x + 14}
        y1={y + 40}
        x2={x + width - 14}
        y2={y + 40}
        className="pk-schematic-box-divider"
      />
      <text
        x={centerX}
        y={y + 66}
        textAnchor="middle"
        className={
          primaryWarn
            ? 'pk-schematic-box-value pk-schematic-value-warn'
            : variant === 'peripheral'
              ? 'pk-schematic-box-secondary-title'
              : 'pk-schematic-box-value'
        }
      >
        {primaryText}
      </text>
      <text x={centerX} y={y + 85} textAnchor="middle" className="pk-schematic-subtitle">
        {subtitle}
      </text>
    </g>
  );
}

export function HorizontalElimination({
  elimination,
  startX,
  y,
  compact,
  markers,
}: {
  readonly elimination: SchematicEliminationSpec;
  readonly startX: number;
  readonly y: number;
  readonly compact: boolean;
  readonly markers: SchematicMarkerIds;
}) {
  if (elimination.kind === 'michaelis-menten') {
    const pillX = compact ? startX + 32 : startX + 46;
    const pillWidth = compact ? 142 : 150;
    const pillCenterX = pillX + pillWidth / 2;
    const arrowEndX = pillX + pillWidth + 24;
    const sinkX = arrowEndX + 10;

    return (
      <g className="pk-schematic-elimination pk-schematic-elimination-mm">
        <line
          x1={startX}
          y1={y}
          x2={pillX}
          y2={y}
          className="pk-schematic-arrow pk-schematic-arrow-mm"
        />
        <rect
          x={pillX}
          y={y - 18}
          width={pillWidth}
          height={36}
          rx={18}
          className="pk-schematic-mm-pill"
        />
        <text x={pillCenterX} y={y + 4} textAnchor="middle" className="pk-schematic-mm-law">
          {elimination.rateLaw}
        </text>
        <line
          x1={pillX + pillWidth}
          y1={y}
          x2={arrowEndX}
          y2={y}
          className="pk-schematic-arrow pk-schematic-arrow-mm"
          markerEnd={`url(#${markers.mm})`}
        />
        <text
          x={pillCenterX}
          y={y - 44}
          textAnchor="middle"
          className={schematicValueClass(elimination.vmax, 'pk-schematic-rate-value')}
        >
          {elimination.vmax.text}
        </text>
        <text x={pillCenterX} y={y - 27} textAnchor="middle" className="pk-schematic-subtitle">
          Saturable (Michaelis–Menten)
        </text>
        <text
          x={pillCenterX}
          y={y + 38}
          textAnchor="middle"
          className={schematicValueClass(elimination.km, 'pk-schematic-rate-value')}
        >
          {elimination.km.text}
        </text>
        <text x={pillCenterX} y={y + 54} textAnchor="middle" className="pk-schematic-subtitle">
          Michaelis constant
        </text>
        <text x={sinkX} y={y + 4} className="pk-schematic-sink-label pk-schematic-sink-mm">
          Elim.
        </text>
      </g>
    );
  }

  const arrowEndX = compact ? startX + 154 : startX + 194;
  const midX = (startX + arrowEndX) / 2;
  const sinkX = arrowEndX + 10;

  return (
    <g className="pk-schematic-elimination pk-schematic-elimination-linear">
      <line
        x1={startX}
        y1={y}
        x2={arrowEndX}
        y2={y}
        className="pk-schematic-arrow pk-schematic-arrow-elim"
        markerEnd={`url(#${markers.elim})`}
      />
      <text
        x={midX}
        y={y - 32}
        textAnchor="middle"
        className={schematicValueClass(elimination.rate, 'pk-schematic-rate-value')}
      >
        {elimination.rate.text}
      </text>
      <text x={midX} y={y - 14} textAnchor="middle" className="pk-schematic-subtitle">
        Elimination rate
      </text>
      <text
        x={midX}
        y={y + 22}
        textAnchor="middle"
        className={schematicValueClass(elimination.clearance, 'pk-schematic-mono-strong')}
      >
        {elimination.clearance.text}
      </text>
      {elimination.halfLife && (
        <text
          x={midX}
          y={y + 40}
          textAnchor="middle"
          className={schematicValueClass(elimination.halfLife, 'pk-schematic-mono-muted')}
        >
          {elimination.halfLife.text}
        </text>
      )}
      <text x={sinkX} y={y + 4} className="pk-schematic-sink-label">
        Elimination
      </text>
    </g>
  );
}

export function MultiCompSummaryFooter({
  summary,
  y = 246,
}: {
  readonly summary: ModelSchematicSpec['systemSummary'];
  readonly y?: number;
}) {
  if (summary.length === 0) {
    return null;
  }
  return (
    <g className="pk-schematic-summary-bar">
      <line x1={24} y1={y} x2={736} y2={y} className="pk-schematic-box-divider" />
      <text x={380} y={y + 22} textAnchor="middle" className="pk-schematic-summary-text">
        {summary.map((item, idx) => (
          <tspan key={item.key}>
            {idx > 0 ? '   |   ' : ''}
            <tspan className={item.highUncertainty ? 'pk-schematic-value-warn' : undefined}>
              {item.text}
            </tspan>
          </tspan>
        ))}
      </text>
    </g>
  );
}
