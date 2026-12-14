import { useId, useMemo, useRef } from 'react';
import { type ModelCandidateResult, type TimeUnit } from '../../pk';
import { PlotExportActions } from './PlotExportActions';
import {
  OneCompExtravascularDiagram,
  OneCompIvDiagram,
  ThreeCompIvDiagram,
  TwoCompExtravascularDiagram,
  TwoCompIvDiagram,
} from './SchematicDiagrams';
import { type SchematicMarkerIds } from './SchematicPrimitives';
import { buildModelSchematic } from './modelSchematic';

export interface CompartmentalModelSchematicProps {
  readonly candidate: ModelCandidateResult | null;
  readonly timeUnit?: TimeUnit;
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
    spec.topology === 'three-comp-iv'
      ? 324
      : spec.topology === 'two-comp-iv' || spec.topology === 'two-comp-extravascular'
        ? 286
        : spec.topology === 'one-comp-extravascular'
          ? 210
          : 198;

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
          {spec.topology === 'three-comp-iv' && <ThreeCompIvDiagram spec={spec} markers={markers} />}
          {spec.topology === 'two-comp-extravascular' && (
            <TwoCompExtravascularDiagram spec={spec} markers={markers} />
          )}
        </svg>
      </div>
    </figure>
  );
}
