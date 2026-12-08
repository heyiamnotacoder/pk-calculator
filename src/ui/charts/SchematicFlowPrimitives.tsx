import {
  schematicValueClass,
  type SchematicAbsorptionSpec,
  type SchematicEliminationSpec,
  type SchematicParamAnnotation,
  type SchematicPeripheralSpec,
} from './modelSchematic';

export function AbsorptionArrow({
  startX,
  endX,
  y,
  absorption,
  flipFlopLabel,
  markerId,
}: {
  readonly startX: number;
  readonly endX: number;
  readonly y: number;
  readonly absorption: SchematicAbsorptionSpec;
  readonly flipFlopLabel: string;
  readonly markerId: string;
}) {
  const midX = (startX + endX) / 2;
  return (
    <g className="pk-schematic-absorption">
      <line
        x1={startX}
        y1={y}
        x2={endX}
        y2={y}
        className="pk-schematic-arrow pk-schematic-arrow-input"
        markerEnd={`url(#${markerId})`}
      />
      <text
        x={midX}
        y={y - 28}
        textAnchor="middle"
        className={schematicValueClass(absorption.rate, 'pk-schematic-rate-value')}
      >
        {absorption.rate.text}
      </text>
      <text
        x={midX}
        y={y - 12}
        textAnchor="middle"
        className={
          absorption.flipFlop
            ? 'pk-schematic-subtitle pk-schematic-value-warn'
            : 'pk-schematic-subtitle'
        }
      >
        {absorption.flipFlop ? flipFlopLabel : 'Absorption'}
      </text>
      {absorption.halfLife && (
        <text
          x={midX}
          y={y + 24}
          textAnchor="middle"
          className={schematicValueClass(absorption.halfLife, 'pk-schematic-mono-muted')}
        >
          {absorption.halfLife.text}
        </text>
      )}
      {absorption.lagTime && (
        <text
          x={midX}
          y={y + (absorption.halfLife ? 40 : 24)}
          textAnchor="middle"
          className={schematicValueClass(absorption.lagTime, 'pk-schematic-mono-muted')}
        >
          {absorption.lagTime.text}
        </text>
      )}
    </g>
  );
}

export interface ExchangeArrowLabels {
  readonly topRate: SchematicParamAnnotation;
  readonly bottomRate: SchematicParamAnnotation;
  readonly clearance: SchematicParamAnnotation;
}

export function BidirectionalExchangeArrows({
  xRange,
  yRange = [70, 98],
  exchange,
  reverse = false,
  markerId,
}: {
  readonly xRange: readonly [number, number];
  readonly yRange?: readonly [number, number];
  readonly exchange: ExchangeArrowLabels;
  readonly reverse?: boolean;
  readonly markerId: string;
}) {
  const [leftX, rightX] = xRange;
  const [topY, bottomY] = yRange;
  const midX = (leftX + rightX) / 2;
  const topStart = reverse ? rightX : leftX;
  const topEnd = reverse ? leftX + 8 : rightX - 8;
  const bottomStart = reverse ? leftX : rightX;
  const bottomEnd = reverse ? rightX - 8 : leftX + 8;

  return (
    <g className="pk-schematic-exchange">
      <line
        x1={topStart}
        y1={topY}
        x2={topEnd}
        y2={topY}
        className="pk-schematic-arrow pk-schematic-arrow-exchange"
        markerEnd={`url(#${markerId})`}
      />
      <text
        x={midX}
        y={topY - 14}
        textAnchor="middle"
        className={schematicValueClass(exchange.topRate, 'pk-schematic-rate-value')}
      >
        {exchange.topRate.text}
      </text>

      <line
        x1={bottomStart}
        y1={bottomY}
        x2={bottomEnd}
        y2={bottomY}
        className="pk-schematic-arrow pk-schematic-arrow-exchange"
        markerEnd={`url(#${markerId})`}
      />
      <text
        x={midX}
        y={bottomY + 18}
        textAnchor="middle"
        className={schematicValueClass(exchange.bottomRate, 'pk-schematic-rate-value')}
      >
        {exchange.bottomRate.text}
      </text>
      <text
        x={midX}
        y={bottomY + 36}
        textAnchor="middle"
        className={schematicValueClass(exchange.clearance, 'pk-schematic-mono-muted')}
      >
        {exchange.clearance.text}
      </text>
    </g>
  );
}

export function PeripheralExchangeArrows({
  leftX,
  rightX,
  peripheral,
  markerId,
}: {
  readonly leftX: number;
  readonly rightX: number;
  readonly peripheral: SchematicPeripheralSpec;
  readonly markerId: string;
}) {
  return (
    <BidirectionalExchangeArrows
      xRange={[leftX, rightX]}
      exchange={{
        topRate: peripheral.k12,
        bottomRate: peripheral.k21,
        clearance: peripheral.clearance,
      }}
      markerId={markerId}
    />
  );
}

export function DownwardLinearElimination({
  centerX,
  startY = 140,
  elimination,
  markerId,
}: {
  readonly centerX: number;
  readonly startY?: number;
  readonly elimination: SchematicEliminationSpec;
  readonly markerId: string;
}) {
  if (elimination.kind !== 'linear') {
    return null;
  }
  const textX = centerX + 16;
  const endY = startY + 72;
  return (
    <g className="pk-schematic-elimination pk-schematic-elimination-linear">
      <line
        x1={centerX}
        y1={startY}
        x2={centerX}
        y2={endY}
        className="pk-schematic-arrow pk-schematic-arrow-elim"
        markerEnd={`url(#${markerId})`}
      />
      <text
        x={textX}
        y={startY + 26}
        className={schematicValueClass(elimination.rate, 'pk-schematic-rate-value')}
      >
        {elimination.rate.text}
      </text>
      <text
        x={textX}
        y={startY + 46}
        className={schematicValueClass(elimination.clearance, 'pk-schematic-mono-strong')}
      >
        {elimination.clearance.text}
      </text>
      <text x={textX} y={startY + 64} className="pk-schematic-subtitle">
        First-order elimination
      </text>
      <text x={centerX} y={endY + 18} textAnchor="middle" className="pk-schematic-sink-label">
        Elimination
      </text>
    </g>
  );
}
