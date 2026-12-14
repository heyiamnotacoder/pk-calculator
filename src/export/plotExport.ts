import { type ExportAdapter } from './exportAdapter';

export type PlotExportTheme = 'light' | 'dark';

export interface SvgExportOptions {
  readonly theme?: PlotExportTheme;
}

export interface PngExportOptions extends SvgExportOptions {
  readonly scale?: number;
}

export interface SerializedSvgResult {
  readonly markup: string;
  readonly width: number;
  readonly height: number;
}

export interface ResolvedPlotPalette {
  readonly cardBg: string;
  readonly plotBg: string;
  readonly onSurface: string;
  readonly onSurfaceVariant: string;
  readonly outline: string;
  readonly gridMajor: string;
  readonly gridMinor: string;
  readonly linear: string;
  readonly semiLog: string;
  readonly fitted: string;
  readonly featherInter: string;
  readonly featherDist: string;
  readonly terminal: string;
  readonly blq: string;
  readonly excluded: string;
  readonly fontSans: string;
  readonly fontMono: string;
}

type PlotPaletteColour = Exclude<keyof ResolvedPlotPalette, 'fontSans' | 'fontMono'>;

/** The tokens.css custom property each exported plot colour comes from. */
export const PLOT_PALETTE_TOKENS: Readonly<Record<PlotPaletteColour, string>> = {
  cardBg: '--md-sys-color-surface-container-lowest',
  plotBg: '--md-sys-color-surface',
  onSurface: '--md-sys-color-on-surface',
  onSurfaceVariant: '--md-sys-color-on-surface-variant',
  outline: '--md-sys-color-outline',
  gridMajor: '--pk-plot-grid-major',
  gridMinor: '--pk-plot-grid-minor',
  linear: '--pk-plot-linear',
  semiLog: '--pk-plot-semilog',
  fitted: '--pk-plot-fitted',
  featherInter: '--pk-plot-feather-inter',
  featherDist: '--pk-plot-feather-dist',
  terminal: '--pk-plot-terminal',
  blq: '--pk-plot-blq',
  excluded: '--pk-plot-excluded',
};

const FONT_SANS = 'Manrope, -apple-system, BlinkMacSystemFont, Segoe UI, system-ui, sans-serif';
const FONT_MONO = 'JetBrains Mono, SF Mono, ui-monospace, Menlo, monospace';

/**
 * Copies of the tokens.css palettes, used when the live tokens cannot be read
 * (no DOM, or exporting the other theme). themePaletteSync.test.ts keeps them equal.
 */
export const PLOT_EXPORT_PALETTES: Readonly<Record<PlotExportTheme, ResolvedPlotPalette>> = {
  light: {
    cardBg: '#ffffff',
    plotBg: '#f2f7f3',
    onSurface: '#132019',
    onSurfaceVariant: '#46574e',
    outline: '#6f8077',
    gridMajor: 'rgba(19, 32, 25, 0.09)',
    gridMinor: 'rgba(19, 32, 25, 0.04)',
    linear: '#3b6b12',
    semiLog: '#1f5f8b',
    fitted: '#0b7a5e',
    featherInter: '#2563eb',
    featherDist: '#b45f06',
    terminal: '#c2410c',
    blq: '#9a5b00',
    excluded: '#6f8077',
    fontSans: FONT_SANS,
    fontMono: FONT_MONO,
  },
  dark: {
    cardBg: '#07110d',
    plotBg: '#0a1611',
    onSurface: '#e6efe9',
    onSurfaceVariant: '#9ab2a5',
    outline: '#6f8a7d',
    gridMajor: 'rgba(230, 239, 233, 0.08)',
    gridMinor: 'rgba(230, 239, 233, 0.035)',
    linear: '#c6f06b',
    semiLog: '#8fcfff',
    fitted: '#5fe3be',
    featherInter: '#93c5fd',
    featherDist: '#f6c453',
    terminal: '#ffad7d',
    blq: '#f6c453',
    excluded: '#6f8a7d',
    fontSans: FONT_SANS,
    fontMono: FONT_MONO,
  },
};

function readTokenOrFallback(
  style: CSSStyleDeclaration | null,
  token: string,
  fallback: string,
): string {
  const val = style?.getPropertyValue(token).trim();
  return val && !val.includes('var(') ? val : fallback;
}

function resolvePlotPalette(svg: SVGSVGElement, theme: PlotExportTheme): ResolvedPlotPalette {
  const base = PLOT_EXPORT_PALETTES[theme];
  if (typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') {
    return base;
  }
  const domTheme =
    svg.closest('[data-theme]')?.getAttribute('data-theme') ??
    document.documentElement.getAttribute('data-theme');
  if (domTheme && domTheme !== theme) {
    return base;
  }
  const style = window.getComputedStyle(svg);
  const colours = Object.fromEntries(
    (Object.entries(PLOT_PALETTE_TOKENS) as [PlotPaletteColour, string][]).map(([key, token]) => [
      key,
      readTokenOrFallback(style, token, base[key]),
    ]),
  ) as Record<PlotPaletteColour, string>;
  return { ...base, ...colours };
}

function buildStandalonePlotCss(p: ResolvedPlotPalette): string {
  return [
    `svg { font-family: ${p.fontSans}; }`,
    `.pk-plot-bg { fill: ${p.plotBg}; }`,
    `.pk-plot-grid-major { stroke: ${p.gridMajor}; stroke-width: 1; }`,
    `.pk-plot-grid-minor { stroke: ${p.gridMinor}; stroke-width: 0.75; }`,
    `.pk-plot-axis-line { stroke: ${p.outline}; stroke-width: 1.25; }`,
    `.pk-plot-tick { stroke: ${p.outline}; stroke-width: 1; }`,
    `.pk-plot-tick-label { fill: ${p.onSurfaceVariant}; font-family: ${p.fontMono}; font-size: 11px; }`,
    `.pk-plot-axis-label { fill: ${p.onSurface}; font-family: ${p.fontSans}; font-size: 12px; font-weight: 500; }`,
    `.pk-plot-blq-note { fill: ${p.onSurfaceVariant}; font-size: 10.5px; font-style: italic; }`,
    `.pk-plot-line { stroke: ${p.linear}; stroke-width: 2.25; stroke-linejoin: round; stroke-linecap: round; fill: none; }`,
    `.pk-plot-line-semilog { stroke: ${p.semiLog}; }`,
    `.pk-plot-line-observed-muted { stroke: ${p.outline}; stroke-width: 1.25; stroke-dasharray: 2 3; opacity: 0.45; }`,
    `.pk-plot-fitted-curve { stroke: ${p.fitted}; stroke-width: 2.5; stroke-linecap: round; stroke-linejoin: round; fill: none; }`,
    `.pk-plot-terminal-line { stroke: ${p.terminal}; stroke-width: 2.25; stroke-dasharray: 6 4; stroke-linecap: round; fill: none; }`,
    `.pk-plot-terminal-label { fill: ${p.terminal}; font-family: ${p.fontMono}; font-size: 10.5px; font-weight: 600; font-variant-numeric: tabular-nums; paint-order: stroke; stroke: ${p.plotBg}; stroke-width: 3px; stroke-linejoin: round; }`,
    `.pk-plot-feathering-terminal { stroke: ${p.terminal}; stroke-width: 2; stroke-dasharray: 7 4; stroke-linecap: round; fill: none; }`,
    `.pk-plot-feathering-intermediate { stroke: ${p.featherInter}; stroke-width: 2; stroke-dasharray: 6 3; stroke-linecap: round; fill: none; }`,
    `.pk-plot-feathering-distribution, .pk-plot-feathering-absorption { stroke: ${p.featherDist}; stroke-width: 2; stroke-dasharray: 4 3; stroke-linecap: round; fill: none; }`,
    `.pk-plot-peeled-point { fill: ${p.cardBg}; stroke: ${p.featherDist}; stroke-width: 1.75; }`,
    `.pk-plot-point-active { fill: ${p.linear}; stroke: ${p.cardBg}; stroke-width: 1.75; }`,
    `.pk-plot-point-semilog { fill: ${p.semiLog}; }`,
    `.pk-plot-point-terminal { fill: ${p.terminal}; }`,
    `.pk-plot-point-terminal-ring { fill: none; stroke: ${p.terminal}; stroke-width: 1.75; opacity: 0.72; }`,
    `.pk-plot-point-blq polygon { fill: ${p.cardBg}; stroke: ${p.blq}; stroke-width: 2; }`,
    `.pk-plot-point-blq-zero polygon { fill: ${p.blq}; stroke: ${p.cardBg}; stroke-width: 1.5; }`,
    `.pk-plot-point-blq-omitted polygon { fill: ${p.cardBg}; stroke: ${p.blq}; stroke-width: 2; }`,
    `.pk-plot-point-excluded circle { fill: ${p.cardBg}; stroke: ${p.excluded}; stroke-width: 1.75; stroke-dasharray: 2 2; }`,
    `.pk-plot-point-excluded line { stroke: ${p.excluded}; stroke-width: 1.5; }`,
    `.pk-area-stop-linear-start { stop-color: ${p.linear}; stop-opacity: 0.2; }`,
    `.pk-area-stop-linear-end { stop-color: ${p.linear}; stop-opacity: 0; }`,
    `.pk-area-stop-fitted-start { stop-color: ${p.fitted}; stop-opacity: 0.2; }`,
    `.pk-area-stop-fitted-end { stop-color: ${p.fitted}; stop-opacity: 0; }`,
    `.pk-plot-dose-marker-line { stroke: ${p.linear}; stroke-width: 1.4; stroke-dasharray: 4 3; opacity: 0.65; }`,
    `.pk-plot-dose-marker-label { fill: ${p.linear}; font-family: ${p.fontMono}; font-size: 10px; font-weight: 700; font-variant-numeric: tabular-nums; }`,
    `.pk-residual-zero-line { stroke: ${p.outline}; stroke-width: 1.5; stroke-dasharray: 5 4; }`,
    `.pk-residual-stem { stroke: ${p.outline}; stroke-width: 1.25; opacity: 0.55; }`,
    `.pk-residual-dot { stroke: ${p.cardBg}; stroke-width: 1.5; }`,
    `.pk-residual-dot-pos { fill: ${p.linear}; }`,
    `.pk-residual-dot-neg { fill: ${p.terminal}; }`,
    `.pk-residual-point-label { font-family: ${p.fontMono}; font-size: 9.5px; font-weight: 600; font-variant-numeric: tabular-nums; paint-order: stroke; stroke: ${p.plotBg}; stroke-width: 2.5px; stroke-linejoin: round; }`,
    `.pk-residual-point-label-pos { fill: ${p.linear}; }`,
    `.pk-residual-point-label-neg { fill: ${p.terminal}; }`,
    `.pk-regimen-curve { stroke: ${p.linear}; stroke-width: 2.4; stroke-linecap: round; stroke-linejoin: round; fill: none; }`,
    `.pk-regimen-target-line { stroke: ${p.fitted}; stroke-width: 1.8; stroke-dasharray: 6 4; }`,
    `.pk-regimen-observed-line { stroke: ${p.featherDist}; stroke-width: 1.6; stroke-dasharray: 3 3; }`,
    `.pk-regimen-window-band { fill: ${p.fitted}; fill-opacity: 0.14; }`,
    `.pk-regimen-window-bound { stroke: ${p.fitted}; stroke-width: 1.4; stroke-dasharray: 5 4; }`,
    `.pk-regimen-ref-label { fill: ${p.fitted}; font-size: 10.5px; font-weight: 600; }`,
    `.pk-regimen-obs-label { fill: ${p.featherDist}; font-size: 10.5px; font-weight: 600; }`,
    `.pk-regimen-dose-tick { fill: ${p.outline}; opacity: 0.65; }`,
    `.pk-regimen-dose-tick-ld { fill: ${p.terminal}; opacity: 0.95; }`,
    `.pk-schematic-bg { fill: ${p.cardBg}; stroke: ${p.gridMajor}; stroke-width: 1; }`,
    `.pk-schematic-box { stroke-width: 2; }`,
    `.pk-schematic-box-central { fill: ${p.plotBg}; stroke: ${p.linear}; }`,
    `.pk-schematic-box-peripheral { fill: ${p.plotBg}; stroke: ${p.outline}; stroke-dasharray: 5 3; }`,
    `.pk-schematic-box-depot { fill: ${p.plotBg}; stroke: ${p.fitted}; }`,
    `.pk-schematic-badge-central { fill: ${p.linear}; }`,
    `.pk-schematic-badge-peripheral { fill: ${p.outline}; }`,
    `.pk-schematic-badge-depot { fill: ${p.fitted}; }`,
    `.pk-schematic-badge-text { font-family: ${p.fontMono}; font-size: 11px; font-weight: 700; fill: ${p.cardBg}; }`,
    `.pk-schematic-box-title { font-family: ${p.fontSans}; font-size: 13px; font-weight: 700; fill: ${p.onSurface}; }`,
    `.pk-schematic-box-divider { stroke: ${p.gridMajor}; stroke-width: 1; }`,
    `.pk-schematic-box-value { font-family: ${p.fontMono}; font-size: 13px; font-weight: 700; fill: ${p.onSurface}; }`,
    `.pk-schematic-box-secondary-title { font-family: ${p.fontSans}; font-size: 12px; font-weight: 600; fill: ${p.onSurface}; }`,
    `.pk-schematic-input-title { font-family: ${p.fontSans}; font-size: 12px; font-weight: 700; fill: ${p.fitted}; }`,
    `.pk-schematic-rate-value { font-family: ${p.fontMono}; font-size: 12px; font-weight: 700; fill: ${p.onSurface}; }`,
    `.pk-schematic-mono-strong { font-family: ${p.fontMono}; font-size: 11.5px; font-weight: 600; fill: ${p.onSurface}; }`,
    `.pk-schematic-mono-muted { font-family: ${p.fontMono}; font-size: 11px; font-weight: 500; fill: ${p.onSurfaceVariant}; }`,
    `.pk-schematic-subtitle { font-family: ${p.fontSans}; font-size: 10.5px; font-weight: 500; fill: ${p.onSurfaceVariant}; }`,
    `.pk-schematic-arrow { stroke-width: 2; stroke-linecap: round; fill: none; }`,
    `.pk-schematic-arrow-input { stroke: ${p.fitted}; }`,
    `.pk-schematic-arrow-exchange { stroke: ${p.linear}; }`,
    `.pk-schematic-arrow-elim { stroke: ${p.terminal}; }`,
    `.pk-schematic-arrow-mm { stroke: ${p.blq}; }`,
    `.pk-schematic-head-input { fill: ${p.fitted}; }`,
    `.pk-schematic-head-exchange { fill: ${p.linear}; }`,
    `.pk-schematic-head-elim { fill: ${p.terminal}; }`,
    `.pk-schematic-head-mm { fill: ${p.blq}; }`,
    `.pk-schematic-mm-pill { fill: ${p.plotBg}; stroke: ${p.blq}; stroke-width: 1.75; }`,
    `.pk-schematic-mm-law { font-family: ${p.fontMono}; font-size: 11px; font-weight: 700; fill: ${p.onSurface}; }`,
    `.pk-schematic-sink-label { font-family: ${p.fontSans}; font-size: 11px; font-weight: 700; fill: ${p.terminal}; }`,
    `.pk-schematic-sink-mm { fill: ${p.blq}; }`,
    `.pk-schematic-summary-text { font-family: ${p.fontMono}; font-size: 11px; font-weight: 600; fill: ${p.onSurfaceVariant}; }`,
    `.pk-schematic-value-warn { fill: ${p.blq}; }`,
  ].join('\n');
}

/** The active Multi-Dose NCA interval AUC shading (PlotCurveOverlays) is data, not decoration. */
const ACTIVE_INTERVAL_AUC_FILL_SELECTOR = '.pk-plot-area-fill-active-interval';

function parseSvgDimensions(svg: SVGSVGElement): { readonly width: number; readonly height: number } {
  const viewBox = svg.getAttribute('viewBox');
  if (viewBox) {
    const parts = viewBox
      .trim()
      .split(/[\s,]+/)
      .map(Number);
    const width = parts[2];
    const height = parts[3];
    if (
      width !== undefined &&
      height !== undefined &&
      Number.isFinite(width) &&
      Number.isFinite(height) &&
      width > 0 &&
      height > 0
    ) {
      return { width, height };
    }
  }
  const attrW = Number(svg.getAttribute('width'));
  const attrH = Number(svg.getAttribute('height'));
  return {
    width: Number.isFinite(attrW) && attrW > 0 ? attrW : 580,
    height: Number.isFinite(attrH) && attrH > 0 ? attrH : 340,
  };
}

export function serializeStandaloneSvg(
  svg: SVGSVGElement,
  options?: SvgExportOptions,
): SerializedSvgResult {
  const theme: PlotExportTheme = options?.theme ?? 'light';
  const { width, height } = parseSvgDimensions(svg);
  const palette = resolvePlotPalette(svg, theme);

  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
  clone.setAttribute('width', String(width));
  clone.setAttribute('height', String(height));
  if (!clone.getAttribute('viewBox')) {
    clone.setAttribute('viewBox', `0 0 ${width} ${height}`);
  }

  // Strip interactive-only transient overlays and the decorative single-dose area wash so exported
  // figures stay publication-clean; the active Multi-Dose NCA interval AUC shading is data and stays.
  const transientNodes = clone.querySelectorAll(
    `.pk-plot-crosshair, .pk-regimen-hit-area, .pk-plot-dose-marker-hit, .pk-plot-area-fill:not(${ACTIVE_INTERVAL_AUC_FILL_SELECTOR})`,
  );
  transientNodes.forEach((node) => node.remove());
  if (!clone.querySelector('.pk-plot-area-fill')) {
    clone.querySelectorAll('.pk-plot-area-gradient').forEach((node) => node.remove());
  }

  const styleEl = document.createElementNS('http://www.w3.org/2000/svg', 'style');
  styleEl.textContent = buildStandalonePlotCss(palette);

  const bgRect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  bgRect.setAttribute('data-export-background', 'true');
  bgRect.setAttribute('x', '0');
  bgRect.setAttribute('y', '0');
  bgRect.setAttribute('width', String(width));
  bgRect.setAttribute('height', String(height));
  bgRect.setAttribute('fill', palette.cardBg);

  clone.insertBefore(bgRect, clone.firstChild);
  clone.insertBefore(styleEl, clone.firstChild);

  const serializer = new XMLSerializer();
  const serialized = serializer.serializeToString(clone);
  const markup = `<?xml version="1.0" encoding="UTF-8"?>\n${serialized}`;
  return { markup, width, height };
}

export function exportPlotAsSvg(
  svg: SVGSVGElement,
  filenameBase: string,
  adapter: ExportAdapter,
  options?: SvgExportOptions,
): SerializedSvgResult {
  const result = serializeStandaloneSvg(svg, options);
  adapter.download({
    filename: `${filenameBase}.svg`,
    mimeType: 'image/svg+xml;charset=utf-8',
    content: result.markup,
  });
  return result;
}

export async function exportPlotAsPng(
  svg: SVGSVGElement,
  filenameBase: string,
  adapter: ExportAdapter,
  options?: PngExportOptions,
): Promise<SerializedSvgResult> {
  const scale = options?.scale ?? 3;
  const result = serializeStandaloneSvg(svg, options);
  const pngBlob = await adapter.svgToPngBlob(result.markup, {
    width: result.width,
    height: result.height,
    scale,
  });
  adapter.download({
    filename: `${filenameBase}.png`,
    mimeType: 'image/png',
    content: pngBlob,
  });
  return result;
}
