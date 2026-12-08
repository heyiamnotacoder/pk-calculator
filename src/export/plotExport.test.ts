import { describe, expect, it } from 'vitest';
import { createMemoryExportAdapter } from './exportAdapter';
import { exportPlotAsPng, exportPlotAsSvg, serializeStandaloneSvg } from './plotExport';

function createSamplePlotSvg(): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 580 340');
  svg.setAttribute('class', 'pk-plot-svg');

  const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  const bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  bg.setAttribute('class', 'pk-plot-bg');
  bg.setAttribute('width', '490');
  bg.setAttribute('height', '264');
  g.appendChild(bg);

  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('class', 'pk-plot-line');
  path.setAttribute('d', 'M 0 10 L 200 180');
  path.setAttribute('fill', 'none');
  g.appendChild(path);

  const crosshair = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  crosshair.setAttribute('class', 'pk-plot-crosshair');
  g.appendChild(crosshair);

  const hitArea = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  hitArea.setAttribute('class', 'pk-regimen-hit-area');
  g.appendChild(hitArea);

  svg.appendChild(g);
  return svg;
}

describe('plotExport (Seam 1 — Standalone Vector SVG & High-DPI PNG)', () => {
  it('serializes a plot SVG with xmlns, explicit dimensions, background rect, and zero unresolved CSS var() tokens', () => {
    const svg = createSamplePlotSvg();

    const result = serializeStandaloneSvg(svg, { theme: 'light' });

    expect(result.width).toBe(580);
    expect(result.height).toBe(340);
    expect(result.markup).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(result.markup).toContain('viewBox="0 0 580 340"');
    expect(result.markup).toContain('width="580"');
    expect(result.markup).toContain('height="340"');
    expect(result.markup).toContain('data-export-background="true"');
    expect(result.markup).not.toContain('var(--');
    expect(result.markup).toContain('#6750a4');
    expect(result.markup).toContain('.pk-plot-terminal-label');
    expect(result.markup).toContain('.pk-plot-feathering-intermediate');
    expect(result.markup).toContain('.pk-residual-point-label');
  });

  it('strips transient hover crosshairs and interactive hit-test rectangles from exported SVG markup', () => {
    const svg = createSamplePlotSvg();

    const result = serializeStandaloneSvg(svg, { theme: 'light' });

    expect(result.markup).not.toContain('pk-plot-crosshair');
    expect(result.markup).not.toContain('pk-regimen-hit-area');
  });

  it('downloads standalone SVG and high-DPI (3x) PNG payloads through the injected ExportAdapter', async () => {
    const svg = createSamplePlotSvg();
    const adapter = createMemoryExportAdapter();

    exportPlotAsSvg(svg, 'pk-plot-linear-SUBJ01', adapter, { theme: 'light' });
    await exportPlotAsPng(svg, 'pk-plot-linear-SUBJ01', adapter, { theme: 'dark', scale: 3 });

    expect(adapter.downloads).toHaveLength(2);
    expect(adapter.downloads[0]?.filename).toBe('pk-plot-linear-SUBJ01.svg');
    expect(adapter.downloads[0]?.mimeType).toBe('image/svg+xml;charset=utf-8');
    expect(typeof adapter.downloads[0]?.content).toBe('string');

    expect(adapter.downloads[1]?.filename).toBe('pk-plot-linear-SUBJ01.png');
    expect(adapter.downloads[1]?.mimeType).toBe('image/png');
    expect(adapter.downloads[1]?.content).toBeInstanceOf(Blob);
    expect(adapter.pngRenderCalls).toEqual([{ width: 580, height: 340, scale: 3 }]);
  });
});
