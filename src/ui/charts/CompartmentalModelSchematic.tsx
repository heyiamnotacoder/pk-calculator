import { useId, useMemo, useRef } from 'react';
import { type ModelCandidateResult, type TimeUnit } from '../../pk';
import { PlotExportActions } from './PlotExportActions';
import {
  CompartmentBox,
  HorizontalElimination,
  IvInputArrow,
  TwoCompSummaryFooter,
  type SchematicMarkerIds,
} from './SchematicPrimitives';
import {
  buildModelSchematic,
  schematicValueClass,
  type ModelSchematicSpec,
} from './modelSchematic';

export interface CompartmentalModelSchematicProps {
  readonly candidate: ModelCandidateResult | null;
  readonly timeUnit?: TimeUnit;
}

function OneCompIvDiagram({
  spec,
  markers,
}: {
  readonly spec: ModelSchematicSpec;
  readonly markers: SchematicMarkerIds;
}) {
  return (
    <>
      <IvInputArrow
        input={spec.input}
        arrowStartX={152}
        arrowEndX={236}
        y={100}
        labelCenterX={86}
        markerId={markers.input}
      />
      <CompartmentBox
        x={244}
        y={48}
        width={196}
        height={104}
        indexLabel={spec.central.indexLabel}
        title={spec.central.title}
        primaryText={spec.central.volume.text}
        primaryWarn={spec.central.volume.highUncertainty}
        subtitle={spec.central.volume.name}
        variant="central"
      />
      <HorizontalElimination
        elimination={spec.elimination}
        startX={440}
        y={100}
        compact={false}
        markers={markers}
      />
    </>
  );
}

function OneCompExtravascularDiagram({
  spec,
  markers,
}: {
  readonly spec: ModelSchematicSpec;
  readonly markers: SchematicMarkerIds;
}) {
  const absorption = spec.absorption!;
  return (
    <>
      <CompartmentBox
        x={24}
        y={52}
        width={154}
        height={104}
        indexLabel="0"
        title={spec.input.label}
        primaryText={spec.input.badge}
        subtitle={spec.input.detail}
        variant="depot"
      />

      <g className="pk-schematic-absorption">
        <line
          x1={178}
          y1={104}
          x2={302}
          y2={104}
          className="pk-schematic-arrow pk-schematic-arrow-input"
          markerEnd={`url(#${markers.input})`}
        />
        <text
          x={240}
          y={72}
          textAnchor="middle"
          className={schematicValueClass(absorption.rate, 'pk-schematic-rate-value')}
        >
          {absorption.rate.text}
        </text>
        <text
          x={240}
          y={90}
          textAnchor="middle"
          className={
            absorption.flipFlop
              ? 'pk-schematic-subtitle pk-schematic-value-warn'
              : 'pk-schematic-subtitle'
          }
        >
          {absorption.flipFlop ? 'Flip-flop (ka < ke)' : 'Absorption'}
        </text>
        {absorption.halfLife && (
          <text
            x={240}
            y={128}
            textAnchor="middle"
            className={schematicValueClass(absorption.halfLife, 'pk-schematic-mono-muted')}
          >
            {absorption.halfLife.text}
          </text>
        )}
      </g>

      <CompartmentBox
        x={310}
        y={52}
        width={186}
        height={104}
        indexLabel={spec.central.indexLabel}
        title={spec.central.title}
        primaryText={spec.central.volume.text}
        primaryWarn={spec.central.volume.highUncertainty}
        subtitle={spec.central.volume.name}
        variant="central"
      />

      <HorizontalElimination
        elimination={spec.elimination}
        startX={496}
        y={104}
        compact
        markers={markers}
      />
    </>
  );
}

function TwoCompIvDiagram({
  spec,
  markers,
}: {
  readonly spec: ModelSchematicSpec;
  readonly markers: SchematicMarkerIds;
}) {
  const peripheral = spec.peripheral!;
  const elim = spec.elimination;

  return (
    <>
      <IvInputArrow
        input={spec.input}
        arrowStartX={126}
        arrowEndX={194}
        y={88}
        labelCenterX={72}
        markerId={markers.input}
      />

      <CompartmentBox
        x={202}
        y={36}
        width={188}
        height={104}
        indexLabel={spec.central.indexLabel}
        title={spec.central.title}
        primaryText={spec.central.volume.text}
        primaryWarn={spec.central.volume.highUncertainty}
        subtitle={spec.central.volume.name}
        variant="central"
      />

      <g className="pk-schematic-exchange">
        <line
          x1={390}
          y1={74}
          x2={540}
          y2={74}
          className="pk-schematic-arrow pk-schematic-arrow-exchange"
          markerEnd={`url(#${markers.exchange})`}
        />
        <text
          x={468}
          y={60}
          textAnchor="middle"
          className={schematicValueClass(peripheral.k12, 'pk-schematic-rate-value')}
        >
          {peripheral.k12.text}
        </text>

        <line
          x1={548}
          y1={104}
          x2={398}
          y2={104}
          className="pk-schematic-arrow pk-schematic-arrow-exchange"
          markerEnd={`url(#${markers.exchange})`}
        />
        <text
          x={468}
          y={124}
          textAnchor="middle"
          className={schematicValueClass(peripheral.k21, 'pk-schematic-rate-value')}
        >
          {peripheral.k21.text}
        </text>
      </g>

      <CompartmentBox
        x={548}
        y={36}
        width={186}
        height={104}
        indexLabel={peripheral.indexLabel}
        title={peripheral.title}
        primaryText="Tissue compartment"
        subtitle={peripheral.subtitle}
        variant="peripheral"
      />

      {elim.kind === 'linear' && (
        <g className="pk-schematic-elimination pk-schematic-elimination-linear">
          <line
            x1={296}
            y1={140}
            x2={296}
            y2={212}
            className="pk-schematic-arrow pk-schematic-arrow-elim"
            markerEnd={`url(#${markers.elim})`}
          />
          <text
            x={312}
            y={166}
            className={schematicValueClass(elim.rate, 'pk-schematic-rate-value')}
          >
            {elim.rate.text}
          </text>
          <text
            x={312}
            y={186}
            className={schematicValueClass(elim.clearance, 'pk-schematic-mono-strong')}
          >
            {elim.clearance.text}
          </text>
          <text x={312} y={204} className="pk-schematic-subtitle">
            First-order elimination
          </text>
          <text x={296} y={230} textAnchor="middle" className="pk-schematic-sink-label">
            Elimination
          </text>
        </g>
      )}

      <TwoCompSummaryFooter summary={spec.systemSummary} />
    </>
  );
}

export function CompartmentalModelSchematic({
  candidate,
  timeUnit,
}: CompartmentalModelSchematicProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const rawId = useId();
  const markerPrefix = rawId.replace(/[^a-zA-Z0-9_-]/g, '');

  const spec = useMemo(
    () => buildModelSchematic(candidate, { timeUnit }),
    [candidate, timeUnit],
  );

  if (!spec) {
    return null;
  }

  const markers: SchematicMarkerIds = {
    input: `${markerPrefix}-arrow-input`,
    exchange: `${markerPrefix}-arrow-exchange`,
    elim: `${markerPrefix}-arrow-elim`,
    mm: `${markerPrefix}-arrow-mm`,
  };

  const viewBoxHeight =
    spec.topology === 'two-comp-iv' ? 286 : spec.topology === 'one-comp-extravascular' ? 210 : 198;

  return (
    <figure
      className="pk-schematic-figure"
      data-testid="model-schematic-diagram"
      data-model-id={spec.modelId}
    >
      <figcaption className="pk-schematic-header">
        <div className="pk-schematic-caption">
          <span className="pk-schematic-title">Model Schematic</span>
          <span className="pk-schematic-model-name">{spec.label}</span>
        </div>
        <PlotExportActions
          svgRef={svgRef}
          filenameBase={`pk-schematic-${spec.modelId}`}
          plotLabel={`${spec.shortLabel} schematic`}
        />
      </figcaption>

      <div className="pk-schematic-canvas">
        <svg
          ref={svgRef}
          className="pk-schematic-svg"
          viewBox={`0 0 760 ${viewBoxHeight}`}
          role="img"
          aria-label={`Compartmental schematic diagram for ${spec.label}`}
        >
          <defs>
            <marker
              id={markers.input}
              markerWidth="8"
              markerHeight="8"
              refX="7"
              refY="4"
              orient="auto"
              markerUnits="strokeWidth"
            >
              <path d="M0,1 L7,4 L0,7 Z" className="pk-schematic-head-input" />
            </marker>
            <marker
              id={markers.exchange}
              markerWidth="8"
              markerHeight="8"
              refX="7"
              refY="4"
              orient="auto"
              markerUnits="strokeWidth"
            >
              <path d="M0,1 L7,4 L0,7 Z" className="pk-schematic-head-exchange" />
            </marker>
            <marker
              id={markers.elim}
              markerWidth="8"
              markerHeight="8"
              refX="7"
              refY="4"
              orient="auto"
              markerUnits="strokeWidth"
            >
              <path d="M0,1 L7,4 L0,7 Z" className="pk-schematic-head-elim" />
            </marker>
            <marker
              id={markers.mm}
              markerWidth="8"
              markerHeight="8"
              refX="7"
              refY="4"
              orient="auto"
              markerUnits="strokeWidth"
            >
              <path d="M0,1 L7,4 L0,7 Z" className="pk-schematic-head-mm" />
            </marker>
          </defs>

          <rect
            x={1}
            y={1}
            width={758}
            height={viewBoxHeight - 2}
            rx={16}
            className="pk-schematic-bg"
          />

          {spec.topology === 'one-comp-iv' && <OneCompIvDiagram spec={spec} markers={markers} />}
          {spec.topology === 'one-comp-extravascular' && (
            <OneCompExtravascularDiagram spec={spec} markers={markers} />
          )}
          {spec.topology === 'two-comp-iv' && <TwoCompIvDiagram spec={spec} markers={markers} />}
        </svg>
      </div>
    </figure>
  );
}
