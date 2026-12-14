import { type NcaResult, type ProfileUnits } from '../../../pk';
import { formatNumericValue } from '../../format';

export interface TrapezoidalAuditTableProps {
  readonly nca: NcaResult;
  readonly units: ProfileUnits;
}

export function TrapezoidalAuditTable({ nca, units }: TrapezoidalAuditTableProps) {
  const aucUnit = nca.multiDose ? nca.metrics.aucTau.unit : nca.metrics.aucLast.unit;
  const aumcUnit = nca.multiDose ? nca.metrics.aumcTau.unit : nca.metrics.aumcInf.unit;
  return (
    <div className="pk-table-wrap">
      <table className="pk-obs-table" aria-label="Trapezoidal Integration Audit">
        <thead>
          <tr>
            <th scope="col">Interval ({units.time})</th>
            <th scope="col">C₁ → C₂ ({units.concentration})</th>
            <th scope="col">Method</th>
            <th scope="col">ΔAUC ({aucUnit})</th>
            <th scope="col">ΔAUMC ({aumcUnit})</th>
          </tr>
        </thead>
        <tbody>
          {nca.segments.map((seg, idx) => (
            <tr key={`${seg.tStartBase}-${seg.tEndBase}-${idx}`}>
              <td className="pk-mono-cell">
                {formatNumericValue(seg.tStartDisplay)} → {formatNumericValue(seg.tEndDisplay)}
              </td>
              <td className="pk-mono-cell">
                {formatNumericValue(seg.cStartDisplay)} → {formatNumericValue(seg.cEndDisplay)}
              </td>
              <td>
                <span
                  className={
                    seg.method === 'log-down'
                      ? 'pk-obs-badge pk-obs-badge-terminal'
                      : 'pk-obs-badge pk-obs-badge-active'
                  }
                >
                  {seg.method === 'log-down' ? 'Log-Down' : 'Linear'}
                </span>
              </td>
              <td className="pk-mono-cell">{formatNumericValue(seg.aucDisplay)}</td>
              <td className="pk-mono-cell">{formatNumericValue(seg.aumcDisplay)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
