import { getFlipFlopInequalityLabel } from '../../pk';
import {
  AbsorptionArrow,
  BidirectionalExchangeArrows,
  DownwardLinearElimination,
  PeripheralExchangeArrows,
} from './SchematicFlowPrimitives';
import {
  CompartmentBox,
  HorizontalElimination,
  IvInputArrow,
  MultiCompSummaryFooter,
  type SchematicMarkerIds,
} from './SchematicPrimitives';
import { type ModelSchematicSpec } from './modelSchematic';

export function OneCompIvDiagram({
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

export function OneCompExtravascularDiagram({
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

      <AbsorptionArrow
        startX={178}
        endX={302}
        y={104}
        absorption={absorption}
        flipFlopLabel={`Flip-flop (${getFlipFlopInequalityLabel(spec.modelId)})`}
        markerId={markers.input}
      />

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

export function TwoCompIvDiagram({
  spec,
  markers,
}: {
  readonly spec: ModelSchematicSpec;
  readonly markers: SchematicMarkerIds;
}) {
  const peripheral = spec.peripheral!;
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

      <PeripheralExchangeArrows
        leftX={390}
        rightX={548}
        peripheral={peripheral}
        markerId={markers.exchange}
      />

      <CompartmentBox
        x={548}
        y={36}
        width={186}
        height={104}
        indexLabel={peripheral.indexLabel}
        title={peripheral.title}
        primaryText={peripheral.volume.text}
        primaryWarn={peripheral.volume.highUncertainty}
        subtitle={peripheral.subtitle}
        variant="peripheral"
      />

      <DownwardLinearElimination
        centerX={296}
        elimination={spec.elimination}
        markerId={markers.elim}
      />

      <MultiCompSummaryFooter summary={spec.systemSummary} />
    </>
  );
}

export function TwoCompExtravascularDiagram({
  spec,
  markers,
}: {
  readonly spec: ModelSchematicSpec;
  readonly markers: SchematicMarkerIds;
}) {
  const absorption = spec.absorption!;
  const peripheral = spec.peripheral!;

  return (
    <>
      <CompartmentBox
        x={20}
        y={36}
        width={126}
        height={104}
        indexLabel="0"
        title={spec.input.label}
        primaryText={spec.input.badge}
        subtitle={spec.input.detail}
        variant="depot"
      />

      <AbsorptionArrow
        startX={146}
        endX={236}
        y={88}
        absorption={absorption}
        flipFlopLabel={`Flip-flop (${getFlipFlopInequalityLabel(spec.modelId)})`}
        markerId={markers.input}
      />

      <CompartmentBox
        x={244}
        y={36}
        width={176}
        height={104}
        indexLabel={spec.central.indexLabel}
        title={spec.central.title}
        primaryText={spec.central.volume.text}
        primaryWarn={spec.central.volume.highUncertainty}
        subtitle={spec.central.volume.name}
        variant="central"
      />

      <PeripheralExchangeArrows
        leftX={420}
        rightX={564}
        peripheral={peripheral}
        markerId={markers.exchange}
      />

      <CompartmentBox
        x={564}
        y={36}
        width={176}
        height={104}
        indexLabel={peripheral.indexLabel}
        title={peripheral.title}
        primaryText={peripheral.volume.text}
        primaryWarn={peripheral.volume.highUncertainty}
        subtitle={peripheral.subtitle}
        variant="peripheral"
      />

      <DownwardLinearElimination
        centerX={332}
        elimination={spec.elimination}
        markerId={markers.elim}
      />

      <MultiCompSummaryFooter summary={spec.systemSummary} />
    </>
  );
}

export function ThreeCompIvDiagram({
  spec,
  markers,
}: {
  readonly spec: ModelSchematicSpec;
  readonly markers: SchematicMarkerIds;
}) {
  const shallow = spec.peripheral!;
  const deep = spec.deepPeripheral!;
  const centerX = 380;

  return (
    <>
      <g className="pk-schematic-input" data-input-kind={spec.input.kind}>
        <text x={centerX + 16} y={24} className="pk-schematic-input-title">
          {spec.input.label} ({spec.input.badge})
        </text>
        <text x={centerX + 16} y={40} className="pk-schematic-subtitle">
          {spec.input.detail}
        </text>
        <line
          x1={centerX}
          y1={16}
          x2={centerX}
          y2={66}
          className="pk-schematic-arrow pk-schematic-arrow-input"
          markerEnd={`url(#${markers.input})`}
        />
      </g>

      <CompartmentBox
        x={20}
        y={74}
        width={166}
        height={104}
        indexLabel={shallow.indexLabel}
        title={shallow.title}
        primaryText={shallow.volume.text}
        primaryWarn={shallow.volume.highUncertainty}
        subtitle="Shallow peripheral"
        variant="peripheral"
      />

      <BidirectionalExchangeArrows
        xRange={[186, 292]}
        yRange={[108, 136]}
        exchange={{
          topRate: shallow.k12,
          bottomRate: shallow.k21,
          clearance: shallow.clearance,
        }}
        reverse
        markerId={markers.exchange}
      />

      <CompartmentBox
        x={292}
        y={74}
        width={176}
        height={104}
        indexLabel={spec.central.indexLabel}
        title={spec.central.title}
        primaryText={spec.central.volume.text}
        primaryWarn={spec.central.volume.highUncertainty}
        subtitle={spec.central.volume.name}
        variant="central"
      />

      <BidirectionalExchangeArrows
        xRange={[468, 574]}
        yRange={[108, 136]}
        exchange={{
          topRate: deep.k13,
          bottomRate: deep.k31,
          clearance: deep.clearance,
        }}
        markerId={markers.exchange}
      />

      <CompartmentBox
        x={574}
        y={74}
        width={166}
        height={104}
        indexLabel={deep.indexLabel}
        title={deep.title}
        primaryText={deep.volume.text}
        primaryWarn={deep.volume.highUncertainty}
        subtitle="Deep peripheral"
        variant="peripheral"
      />

      <DownwardLinearElimination
        centerX={centerX}
        startY={178}
        elimination={spec.elimination}
        markerId={markers.elim}
      />

      <MultiCompSummaryFooter summary={spec.systemSummary} y={284} />
    </>
  );
}
