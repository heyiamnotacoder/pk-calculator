# 0003: Tailwind CSS v4, Expressive Scientific Instrument Tokens, and D3/SVG Plotting

> Partly superseded by [0004](./0004-own-m3-expressive-primitives.md) (controls now come from the `src/ui/components/` primitives layer) and extended by [0005](./0005-m3-expressive-motion.md) (motion tokens and `motion.css`). The palettes and fonts are superseded by [0011](./0011-canopy-visual-identity.md) (Canopy). D3/SVG plotting and the token file stand.

The UI pairs **Tailwind CSS v4** (`@tailwindcss/vite`) and **Lucide** icons with an expressive, tonal CSS custom-property design system (Porcelain Light and Obsidian Dark themes with bundled local `Plus Jakarta Sans` and `JetBrains Mono` typography), while rendering all pharmacokinetic plots using D3 scales with React SVG rather than a general-purpose dashboard chart wrapper.

## Considered Options

- **`@mui/material` + Recharts**: Heavy default Material 2 styling requiring extensive overrides, and Recharts lacks robust scientific semi-log axis handling, feathered residual overlays, and point-level click-to-toggle interactions.
- **Hand-rolled strict Material 3 CSS only**: Lightweight, but lacked rapid utility composition, icon primitives, and visual warmth/depth for dense scientific multi-pane workflows.
- **Tailwind CSS v4 + Expressive Scientific Instrument tokens + Lucide + D3/SVG plotting (chosen)**: Zero runtime CSS-in-JS overhead, crisp local typography, expressive 2-pane tactile instrument layout (floating pill stage dock, sticky control & KaTeX equation dock beside wide visualization canvases), distinct semantic tiers (kinetic mint, iris-indigo primary, rose terminal slope, amber clinical caution vs. crimson error), and exact D3/SVG control over semi-log scales, AUC gradients, synchronized hover crosshairs, and standalone vector SVG / high-DPI PNG export.

## Consequences

- UI tokens live in `src/ui/theme/tokens.css` and are kept synchronized with `src/export/plotExport.ts` so exported SVGs/PNGs remain theme-accurate without unresolved CSS variables.
- Chart rendering remains a first-class modular layer (`src/ui/charts/`) strictly decoupled from the pure PK computation engine (`src/pk/`).
- Future milestones (V2–V5) must follow `.agents/rules/frontend-design-system.md` to preserve visual consistency across stages.
