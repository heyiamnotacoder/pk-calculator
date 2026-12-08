import {
  schematicValueClass,
  type SchematicAbsorptionSpec,
  type SchematicEliminationSpec,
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
  const midX = (leftX + rightX) / 2;
  return (
    <g className="pk-schematic-exchange">
      <line
        x1={leftX}
        y1={70}
        x2={rightX - 8}
        y2={70}
        className="pk-schematic-arrow pk-schematic-arrow-exchange"
        markerEnd={`url(#${markerId})`}
      />
      <text
        x={midX}
        y={56}
        textAnchor="middle"
        className={schematicValueClass(peripheral.k12, 'pk-schematic-rate-value')}
      >
        {peripheral.k12.text}
      </text>

      <line
        x1={rightX}
        y1={98}
        x2={leftX + 8}
        y2={98}
        className="pk-schematic-arrow pk-schematic-arrow-exchange"
        markerEnd={`url(#${markerId})`}
      />
      <text
        x={midX}
        y={116}
        textAnchor="middle"
        className={schematicValueClass(peripheral.k21, 'pk-schematic-rate-value')}
      >
        {peripheral.k21.text}
      </text>
      <text
        x={midX}
        y={134}
        textAnchor="middle"
        className={schematicValueClass(peripheral.clearance, 'pk-schematic-mono-muted')}
      >
        {peripheral.clearance.text}
      </text>
    </g>
  );
}

export function DownwardLinearElimination({
  centerX,
  elimination,
  markerId,
}: {
  readonly centerX: number;
  readonly elimination: SchematicEliminationSpec;
  readonly markerId: string;
}) {
  if (elimination.kind !== 'linear') {
    return null;
  }
  const textX = centerX + 16;
  return (
    <g className="pk-schematic-elimination pk-schematic-elimination-linear">
      <line
        x1={centerX}
        y1={140}
        x2={centerX}
        y2={212}
        className="pk-schematic-arrow pk-schematic-arrow-elim"
        markerEnd={`url(#${markerId})`}
      />
      <text
        x={textX}
        y={166}
        className={schematicValueClass(elimination.rate, 'pk-schematic-rate-value')}
      >
        {elimination.rate.text}
      </text>
      <text
        x={textX}
        y={186}
        className={schematicValueClass(elimination.clearance, 'pk-schematic-mono-strong')}
      >
        {elimination.clearance.text}
      </text>
      <text x={textX} y={204} className="pk-schematic-subtitle">
        First-order elimination
      </text>
      <text x={centerX} y={230} textAnchor="middle" className="pk-schematic-sink-label">
        Elimination
      </text>
    </g>
  );
}
