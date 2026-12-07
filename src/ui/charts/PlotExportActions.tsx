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
  const [exportError, setExportError] = useState<string | null>(null);

  const handleSvgExport = () => {
    if (!svgRef.current) {
      return;
    }
    setExportError(null);
    exportPlotAsSvg(svgRef.current, filenameBase, exportAdapter, { theme: mode });
  };

  const handlePngExport = () => {
    if (!svgRef.current || exportingPng) {
      return;
    }
    setExportError(null);
    setExportingPng(true);
    void exportPlotAsPng(svgRef.current, filenameBase, exportAdapter, {
      theme: mode,
      scale: 3,
    })
      .catch(() => {
        setExportError('PNG export failed');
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
      {exportError && (
        <span role="status" className="pk-plot-export-error">
          {exportError}
        </span>
      )}
    </div>
  );
}
