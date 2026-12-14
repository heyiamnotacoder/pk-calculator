# 0004: Own Material 3 Expressive Primitives Layer

> Colours and type now follow [0011](./0011-canopy-visual-identity.md) (Canopy); the primitives layer itself stands.

> Motion: see [0005](0005-m3-expressive-motion.md).

Interactive controls are built from a small in-house primitives layer in `src/ui/components/`, one component per Material 3 Expressive component the workbench needs. Feature components compose these primitives; they never hand-write control markup or control CSS classes. This partly supersedes 0003: D3/SVG plotting and the token file stay, but the "Tailwind utilities + hand-written per-stage CSS" approach for controls is replaced.

The first primitive is the **Connected Button Group** (`ConnectedButtonGroup`), the M3 Expressive replacement for the deprecated M3 segmented button. It is used for every single-select choice of 2–5 short options (BLQ policy, weighting scheme, administration route, regimen type, and so on).

## Why

PR #25 shipped one segmented-control markup pattern copy-pasted into 16 call sites with no layout rules of its own. Inside column-flex cards the track stretched to the full card width while its buttons kept their natural size, leaving an empty pill tail. Fixing it once per call site would not stop the next drift.

## Considered Options

- **MUI v9**: still implements Material Design 2 (its own docs say so). Reaching M3, let alone Expressive, means overriding most of the library.
- **`@material/web` (Google)**: in maintenance mode pending new maintainers, and has no Expressive components.
- **`@m3e/web` (third-party Lit web components)**: offers Expressive components, but depends on one maintainer, and Testing Library role queries cannot see inside shadow DOM, which our Seam 2 UI tests rely on.
- **Own primitives (chosen)**: the workbench needs about eight control types. Owning them keeps them light DOM, testable with Testing Library, typed against our domain values, and exactly on the M3 Expressive spec.

## Consequences

- Each primitive has a Seam 1 test file covering its accessibility and behaviour contract (roles, `aria-pressed`, labels, change events), keeping the role/name contract existing workbench tests query. Its layout contract (labels fit their buttons, no empty track) is checked in the browser smoke suite instead, because jsdom cannot measure layout.
- Primitive styles live next to the primitive (`ConnectedButtonGroup.css`) and read only `--md-sys-*` tokens from `src/ui/theme/tokens.css`.
- Planned follow-ups, each its own PR: Button, Text Field (errors shown only after a field is touched), Card emphasis levels, Tabs / Navigation Rail, generated tonal palettes from `@material/material-color-utilities`, the M3 type scale with Roboto Flex, and removing the barely-used Tailwind dependency.
