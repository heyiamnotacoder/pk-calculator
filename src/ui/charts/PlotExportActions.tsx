import { useState, type RefObject } from 'react';
import { exportPlotAsPng, exportPlotAsSvg } from '../../export';
import { useExportAdapter } from '../export/ExportProvider';
import { useOptionalThemeMode } from '../theme/ThemeProvider';

export interface PlotExportActionsProps {
  readonly svgRef: RefObject<SVGSVGElement | null>;
  readonly filenameBase: string;
  readonly plotLabel: string;
}

export function PlotExportActions({ svgRef, filenameBase, plotLabel }: PlotExportActionsProps) {
  const exportAdapter = useExportAdapter();
  const mode = useOptionalThemeMode();
  const [exportingPng, setExportingPng] = useState(false);

  const handleSvgExport = () => {
    if (!svgRef.current) {
      return;
    }
    exportPlotAsSvg(svgRef.current, filenameBase, exportAdapter, { theme: mode });
  };

  const handlePngExport = () => {
    if (!svgRef.current || exportingPng) {
      return;
    }
    setExportingPng(true);
    void exportPlotAsPng(svgRef.current, filenameBase, exportAdapter, {
      theme: mode,
      scale: 3,
    })
      .catch(() => {
        // Ignore browser canvas rasterization cancellation errors
      })
      .finally(() => {
        setExportingPng(false);
      });
  };

  return (
    <div className="pk-plot-export-actions pk-no-print" role="group" aria-label={`Export ${plotLabel}`}>
      <button
        type="button"
        className="pk-plot-export-btn"
        aria-label={`Export ${plotLabel} as SVG`}
        onClick={handleSvgExport}
      >
        SVG
      </button>
      <button
        type="button"
        className="pk-plot-export-btn"
        aria-label={`Export ${plotLabel} as PNG`}
        disabled={exportingPng}
        onClick={handlePngExport}
      >
        {exportingPng ? 'PNG…' : 'PNG'}
      </button>
    </div>
  );
}
