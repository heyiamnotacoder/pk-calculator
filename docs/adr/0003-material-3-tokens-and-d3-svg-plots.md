# 0003: Material Design 3 Token System and Custom D3/SVG Scientific Plotting

The UI implements Google's Material Design 3 specification directly via M3 tonal design tokens (light and dark surfaces, elevation, typography, and shape scales) paired with accessible React primitives, and renders all pharmacokinetic plots using D3 scales with React SVG rather than a general-purpose dashboard chart wrapper.

## Considered Options

- **`@mui/material` + Recharts**: Faster initial component scaffolding, but MUI defaults heavily toward Material 2 styling requiring extensive overrides, and Recharts lacks robust scientific semi-log axis handling, feathered residual overlays, and point-level click-to-toggle interactions.
- **Direct M3 tokens + D3/SVG scientific plotting (chosen)**: Authentic Material Design 3 appearance, zero bundle bloat, exact control over logarithmic scales, interactive Observation toggling (outlier / Terminal Phase), feathered peeling overlays, residual subplots, and clean vector SVG / high-DPI PNG export.

## Consequences

- UI components must maintain consistent M3 accessibility (focus rings, ARIA roles, keyboard navigation) across custom primitives or lightweight headless primitives.
- Chart rendering is a first-class modular layer (`src/ui/charts/`) decoupled from the pure PK computation engine (`src/pk/`).
