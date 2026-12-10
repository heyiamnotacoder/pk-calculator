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

  function createMultiDosePlotSvg(): SVGSVGElement {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = createSamplePlotSvg();
    const defs = document.createElementNS(ns, 'defs');
    const gradient = document.createElementNS(ns, 'linearGradient');
    gradient.setAttribute('id', 'area-grad');
    gradient.setAttribute('class', 'pk-plot-area-gradient');
    for (const cls of ['pk-area-stop-linear-start', 'pk-area-stop-linear-end']) {
      const stop = document.createElementNS(ns, 'stop');
      stop.setAttribute('class', cls);
      gradient.appendChild(stop);
    }
    defs.appendChild(gradient);
    svg.insertBefore(defs, svg.firstChild);

    const g = svg.querySelector('g')!;
    const area = document.createElementNS(ns, 'path');
    area.setAttribute('class', 'pk-plot-area-fill pk-plot-area-fill-active-interval');
    area.setAttribute('data-testid', 'active-nca-interval-auc-fill');
    area.setAttribute('fill', 'url(#area-grad)');
    g.appendChild(area);

    const markers = document.createElementNS(ns, 'g');
    markers.setAttribute('class', 'pk-plot-dose-markers');
    const marker = document.createElementNS(ns, 'g');
    marker.setAttribute('class', 'pk-plot-dose-marker');
    for (const cls of ['pk-plot-dose-marker-line', 'pk-plot-dose-marker-hit']) {
      const el = document.createElementNS(ns, cls.endsWith('line') ? 'line' : 'rect');
      el.setAttribute('class', cls);
      marker.appendChild(el);
    }
    const label = document.createElementNS(ns, 'text');
    label.setAttribute('class', 'pk-plot-dose-marker-label');
    label.textContent = 'D2';
    marker.appendChild(label);
    markers.appendChild(marker);
    g.appendChild(markers);
    return svg;
  }

  it('keeps the active Multi-Dose NCA interval AUC shading and its gradient, with resolved stop colours', () => {
    const result = serializeStandaloneSvg(createMultiDosePlotSvg(), { theme: 'light' });

    expect(result.markup).toContain('data-testid="active-nca-interval-auc-fill"');
    expect(result.markup).toContain('id="area-grad"');
    expect(result.markup).toMatch(/\.pk-area-stop-linear-start \{ stop-color: #6750a4; stop-opacity: 0\.2; \}/);
    expect(result.markup).not.toContain('var(--');
  });

  it('drops the decorative single-dose area fill that is not an NCA interval', () => {
    const svg = createMultiDosePlotSvg();
    const area = svg.querySelector('[data-testid="active-nca-interval-auc-fill"]')!;
    area.setAttribute('data-testid', 'single-dose-auc-fill');
    area.setAttribute('class', 'pk-plot-area-fill');

    const result = serializeStandaloneSvg(svg, { theme: 'light' });

    expect(result.markup).not.toContain('pk-plot-area-fill');
  });

  it('keeps Dosing Event marker lines and labels but strips their hover hit areas', () => {
    const result = serializeStandaloneSvg(createMultiDosePlotSvg(), { theme: 'dark' });

    expect(result.markup).toContain('class="pk-plot-dose-marker-line"');
    expect(result.markup).toContain('>D2</text>');
    expect(result.markup).not.toContain('pk-plot-dose-marker-hit');
    expect(result.markup).toContain('.pk-plot-dose-marker-line { stroke: #d0bcff;');
  });

  it('rasterizes the same marker- and AUC-preserving markup for a high-DPI PNG of a multi-dose plot', async () => {
    const adapter = createMemoryExportAdapter();

    const result = await exportPlotAsPng(createMultiDosePlotSvg(), 'pk-plot-linear-DH', adapter);

    expect(result.markup).toContain('data-testid="active-nca-interval-auc-fill"');
    expect(result.markup).toContain('>D2</text>');
    expect(adapter.downloads[0]?.filename).toBe('pk-plot-linear-DH.png');
    expect(adapter.pngRenderCalls).toEqual([{ width: 580, height: 340, scale: 3 }]);
  });
});
