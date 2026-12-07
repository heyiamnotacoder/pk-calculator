# 0005: No Motion in the UI

The workbench has no motion: no CSS transitions, animations or keyframes, no hover lifts, no smooth scrolling, and no D3 or Web Animations in components. Every state change is instant. This narrows 0004: the primitives follow the M3 Expressive spec for shape, colour, spacing and state layers, but not its motion. For example, a selected connected button snaps to fully round instead of morphing.

## Why

The user asked for "no animation inside the whole UI". This is a measurement tool. Values, plots and selections should change the moment the input changes, with nothing for the eye to follow or wait on. Removing motion also removes the need for `prefers-reduced-motion` branches.

## Consequences

- The M3 motion tokens are gone from `src/ui/theme/tokens.css`. New primitives must not add motion, even where the M3 spec defines it.
- `src/ui/theme/noMotion.test.ts` enforces the rule. It fails on:
  - any transition, animation or keyframes declaration (vendor-prefixed too), or `scroll-behavior: smooth`
  - a `:hover` rule that moves an element
  - motion classes (`transition*`, `animate-*`), `.transition(`, `.animate(`, `requestAnimationFrame` or smooth `scrollIntoView` in `.ts`/`.tsx` source
- Hover and press feedback is a colour or state-layer change only.
