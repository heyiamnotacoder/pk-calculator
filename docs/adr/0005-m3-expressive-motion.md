# 0005: M3 Expressive Motion, Owned in One Place

The workbench uses the M3 Expressive motion scheme: spring-based spatial curves (position, size, shape; a small overshoot) and effects curves (colour, opacity; no overshoot), in fast, default and slow speeds. They live as `--md-sys-motion-expressive-*` tokens in `src/ui/theme/tokens.css`. Every transition and keyframe outside a primitive is declared in `src/ui/theme/motion.css`.

Motion is used where it shows what changed:
- state colour fades on every interactive surface
- a press squish that springs back
- the connected button morph
- a rise when a stage, an expanded proof or a result arrives
- plot points growing on hover
- the landing curve reshaping as you drag

## Why

Earlier ad-hoc 120–180 ms colour fades, scattered across nine stylesheets, made the UI feel snappy but flat. A brief no-motion experiment made it worse. Expressive motion gives each action a visible response. Keeping it in one sheet stops it from drifting back into per-feature CSS with one-off timings.

## Consequences

- `src/ui/theme/motionPolicy.test.ts` enforces the rules. It fails when:
  - a transition or animation is timed without a motion token, or with a raw duration
  - motion is declared outside `motion.css` or a primitive's stylesheet
  - `motion.css` no longer switches motion off under `prefers-reduced-motion: reduce`
- Primitives (`src/ui/components/*.css`) own their motion, such as the connected button group's corner morph, but still use only the tokens.
- Arrival animations run when an element mounts. Stages remount on each switch, so each visit opens with one rise. Re-renders do not replay it.
