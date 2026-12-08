import { getFlipFlopInequalityLabel } from '../../pk';
import {
  AbsorptionArrow,
  DownwardLinearElimination,
  PeripheralExchangeArrows,
} from './SchematicFlowPrimitives';
import {
  CompartmentBox,
  HorizontalElimination,
  IvInputArrow,
  TwoCompSummaryFooter,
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

      <TwoCompSummaryFooter summary={spec.systemSummary} />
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

      <TwoCompSummaryFooter summary={spec.systemSummary} />
    </>
  );
}
