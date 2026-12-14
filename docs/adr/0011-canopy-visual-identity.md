# 0011: Canopy Visual Identity for v0.2.0

> Supersedes the visual parts of [0003](./0003-material-3-tokens-and-d3-svg-plots.md) (Porcelain Light / Obsidian Dark palettes, Plus Jakarta Sans) and the `#6750A4` seed palette assumed by [0004](./0004-own-m3-expressive-primitives.md). The token file, D3/SVG plotting, the primitives layer and the motion tokens of [0005](./0005-m3-expressive-motion.md) all stand.

v0.2.0 adopts **Canopy**, picked from five design templates: a forest-green surface family with a lime primary, a mint kinetic accent for fitted curves, and apricot for terminal slopes. It opens **dark on a first visit**, with a matching **Canopy light** (pale sage surfaces, forest ink, deep-green primary) behind the theme toggle; a stored choice always wins.

- **Type**: Space Grotesk for headings, the wordmark and card titles (`--pk-font-display`), Manrope for body text (`--md-sys-typescale-font-sans`), JetBrains Mono kept for numbers, units, tables and axis ticks. All bundled locally through `@fontsource`.
- **Layout**: the top bar stays (brand, stage rail, actions); only colours, type and panel shape change. The Landing Page becomes a full-bleed hero with a live kinetic curve and a dock (route `ConnectedButtonGroup` plus half-life slider), followed by the four-stage flow and three plain promises.
- **Token names do not change.** The redesign swaps values behind the existing M3 role names (`--md-sys-color-*`, `--pk-*`), so no stylesheet needed new variables apart from `--pk-font-display`.

## Considered Options

- **Keep Material 3 violet and restyle the landing page only**: least churn, but the v0.2.0 release was meant to carry a new identity.
- **Canopy with a side rail**: the template's layout. Rejected: the top bar already holds the stage rail and actions, and moving it would touch every stage's grid for no gain in the workflow.
- **Canopy, top bar kept, dark first (chosen)**: one token swap plus a new landing page.

## Consequences

- `src/export/plotExport.ts` exports `PLOT_PALETTE_TOKENS` (each plot colour's token) and `PLOT_EXPORT_PALETTES` (the fallback copies). `src/ui/theme/themePaletteSync.test.ts` fails if those copies, the export fonts, or the `@media print` plot colours in `print.css` drift from `tokens.css`.
- Hardcoded colours in feature stylesheets are a bug: use tokens or `color-mix()` over tokens so both themes follow.
- Existing users who chose light keep it; everyone else now sees dark.
