# PK Calculator — LinkedIn Carousel Design System & Build Guide

This document describes the visual identity, layout architecture, screenshot capture workflow, and HTML-to-PDF/PNG rendering pipeline used to produce the PK Calculator LinkedIn carousel (`v0.1.0`). Reuse this system for future release carousels (such as `v0.2.0`) so every deck stays visually unified with the app.

---

## 1. Format & Output Specs

- **Canvas dimensions:** `1080 × 1350 px` (4:5 LinkedIn Portrait Carousel — maximizes feed height on desktop and mobile).
- **Outer safe margins:** `64px` top, `68px` left/right, `46px` bottom, leaving a `944px` content column that never collides with LinkedIn's edge carousel arrows or rounded corners.
- **Primary deliverable:** Multi-page vector PDF (`pk-calculator-linkedin-carousel.pdf`) rendered via Playwright `page.pdf({ width: '1080px', height: '1350px', preferCSSPageSize: true, printBackground: true })`. Keeping typography and SVGs vector while embedding 2× Retina PNG screenshots keeps every formula and axis tick sharp at any zoom level.
- **Secondary deliverables:** Individual 2× Retina PNGs (`slides/slide-01.png` … `slide-08.png`, `2160 × 2700 px`) captured with `deviceScaleFactor: 2` for visual QA, X/Instagram cross-posting, or individual slide previews.

---

## 2. Color System (Synced to `src/ui/theme/tokens.css`)

The carousel mirrors PK Calculator's **Material Design 3 Expressive** single-seed Violet-Plum (`#6750A4`) palette using **Obsidian Dark bookends** (Slide 1 Cover and Slide 8 Closing) framing **Porcelain Light analytical slides** (Slides 2–7).

### Dark Bookends (Slides 1 & 8)
| Role | Hex | Usage |
| :--- | :--- | :--- |
| Canvas | `#141218` | Slide background |
| Elevated surface | `#1D1B20` / `#211F26` | Hero chart card, proof cards |
| Higher container | `#2B2930` | Stat readouts, slide counter pill |
| Primary container | `#4F378B` | Brand mark tile, swipe CTA pill, closing link box |
| Primary ink | `#F7F2FA` / `#E6E0E9` | Headlines, card titles |
| Secondary ink | `#CAC4D0` | Body lead text, descriptions |
| Muted ink | `#938F99` | Axis ticks, disclaimers |

### Porcelain Light Body (Slides 2–7)
| Role | Hex | Usage |
| :--- | :--- | :--- |
| Canvas | `#FEF7FF` | Slide background |
| Elevated card | `#FFFFFF` | Framed screenshots, comparison cards |
| Tonal container | `#F3EDF7` | Step cards, info tiles, example pills |
| Accent container | `#EADDFF` | Highlight callout strips, footer counter pill |
| Deep plum banner | `#21005D` | Slide 2 summary statement |
| Primary accent | `#6750A4` | Step badges, brand mark |
| Primary ink | `#1D1B20` | Headlines, card titles |
| Secondary ink | `#49454F` | Body copy, footers |

### Semantic Scientific Accents (Data & Curves Only)
- **Kinetic Teal-Mint** (`#0F766E` light / `#7EE2B8` dark, `#D7F3EF` soft tile): Fitted PK curves, positive identifiability/verification tiles.
- **Terminal Rose** (`#B3265E` light / `#F48FB1` dark): Terminal elimination phase ($\lambda_z$, $t_{1/2,\beta}$), terminal-phase point rings.
- **Amber** (`#9A5B00` light / `#FCD34D` dark): Peeled distribution residuals ($A\cdot e^{-\alpha t}$), BLQ markers, clinical cautions.
- **Plush Violet** (`#D0BCFF` dark): Observed plasma data points on dark plots.

---

## 3. Typography

Both font families are embedded directly as Base64 `@font-face` rules from the repo's local `@fontsource` packages so rendering is 100% deterministic offline with zero font-substitution drift:

- **Display & UI Sans:** `Plus Jakarta Sans` (weights `400, 500, 600, 700, 800`)
  - Cover H1: `70px`, `800` weight, `1.04` line-height, `-0.038em` tracking.
  - Slide H2: `54px`, `800` weight, `1.09` line-height, `-0.035em` tracking.
  - Slide Lead: `24.5px`, `400` weight, `1.44` line-height (aim for 2 clean lines; avoid orphaned single-word 3rd lines).
  - Card Titles / Body: `22–25px` bold titles, `17.5–21px` body.
- **Data, Units, Math & URLs:** `JetBrains Mono` (weights `400, 500, 600, 700`) with `font-variant-numeric: tabular-nums`.
- **Sentence case everywhere:** No tracked-out ALL-CAPS eyebrows, no arbitrary italicized/colored accent words inside headlines.

---

## 4. Slide Architecture & Pacing (8-Slide Arc)

Every slide sits inside a fixed `1080 × 1350 px` flex column with a consistent bottom footer bar (brand mark + `PK Calculator` on left; live URL + `01 / 08` counter pill on right).

| Slide | Theme | Layout Pattern | Core Job |
| :--- | :--- | :--- | :--- |
| **01** | Obsidian Dark | Brand topbar + H1 + custom exact biexponential semi-log SVG + 3 mono stat cards + swipe CTA | Stop the scroll with real pharmacokinetic math, not abstract stock graphics. |
| **02** | Porcelain Light | H2 + 2×2 tonal trade-off cards + deep-plum (`#21005D`) summary banner | Frame the gap between commercial suites, R/Julia scripts, Excel macros, and single-formula calculators. |
| **03** | Porcelain Light | H2 + real Landing Page hero screenshot + 2×2 numbered 4-stage workflow + Direct Dosing callout strip | Show the full user journey and the standalone dosing shortcut at a glance. |
| **04** | Porcelain Light | H2 + real Stage 2 Semi-Log Feathering screenshot + 3-column summary tiles | Explain two-stage deterministic fitting (Feathering → weighted LM, 5 compartmental models + MM, $AIC_c$ guardrails). |
| **05** | Porcelain Light | H2 + real Stage 2 Michaelis–Menten convex semi-log screenshot + 2-column detail tiles | Highlight automatic curvature detection, RK4 ODE integration, regulatory BLQ policy, and interactive overrides. |
| **06** | Porcelain Light | H2 + stacked real Stage 3 NCA 12-metric grid & KaTeX Derivation Trace screenshots | Prove transparency: symbolic formulas side by side with substituted values. |
| **07** | Porcelain Light | H2 + stacked real Stage 4 Recommended Regimen card & Regimen Preview Plot | Connect curve fitting directly to actionable target-based dosing. |
| **08** | Obsidian Dark | H2 + 3 dark proof cards + plum CTA link block + clinical disclaimer | Close on client-side privacy, 6 published benchmarks, exports, and live/GitHub URLs. |

---

## 5. Authentic App Screenshot Pipeline

Rather than drawing fake UI mockups, Slides 3–7 embed **real 2× Retina screenshots** captured directly from the target deployed release (`https://pk-calculator.by-dhruvik.in` for `v0.1.0`):

1. **Scope fidelity:** Always capture from the exact deployed release being announced (never from an unreleased `main` branch) so unreleased models or UI controls cannot leak into screenshots.
2. **Viewport & DPI:** Launch Playwright Chromium at `1120 × 960–1000 px` with `deviceScaleFactor: 2` (`2160 px` wide captures), giving >2× pixel density inside the `944 px` slide column.
3. **Un-sticking headers:** Before taking element screenshots on scrolled sections, set `document.querySelector('header').style.position = 'static'` so the sticky top navigation bar never overlaps plots or tables.
4. **Element-level captures & clean crops:** Prefer `locator.screenshot()` on individual `<figure>` or panel containers. When slicing a tall panel (e.g., Stage 3 KaTeX trace or Stage 4 split view), inspect the crop visually and trim cleanly at card boundaries so no text, equation, or border stub is cut mid-line.
5. **Screenshot framing:** Place every capture inside `.shot-frame` (`background: #FFFFFF`, `border-radius: 24px`, `8–12px` padding, subtle `1px solid rgba(29,27,32,0.09)` border, and soft tonal elevation shadow) with `width: 100%; height: auto` to preserve exact aspect ratios.

---

## 6. Copywriting & Editorial Guardrails

- **Plain, concrete verbs:** Use *runs, fits, plots, ranks, flags, exports, computes* instead of marketing fluff (*empowers, streamlines, revolutionizes, seamless, robust*).
- **Specific numbers over adjectives:** Name exact datasets (*Indomethacin, Kwan 1976; Theophylline, Boeckmann 1994; Phenytoin, Martin & Ludden 1977; ACOP 2016, Schoemaker 2019*), weighting schemes (`1/C²`), and model counts (`5 compartmental models + 1-Comp Michaelis–Menten`).
- **Avoid AI writing tells:** No spaced em dashes in slide body/captions, no negative parallelism (*"not just X, it's Y"*), no rhetorical Q&A, no internal repo jargon (*V1/V2, ADR, Seam, Issue #*).
- **Caption linting:** Check `linkedin-post-caption.md` with `voice_lint.py --genre blog` before publishing.

---

## 7. Folder Layout & Regeneration Commands

```text
design.md                                 # This design & build guide (repo root)
carousel/
├── capture-app.mjs                       # Playwright capture (Landing + Stage 2 Feathering)
├── capture-v1-part2.mjs                  # Playwright capture (Stage 3 NCA/KaTeX, Stage 4, MM)
├── captures-v1/                          # Raw & cropped 2× live app screenshots
├── render-carousel.mjs                   # Generates carousel.html, 8 PNGs, and vector PDF
├── carousel.html                         # Compiled self-contained HTML deck
├── slides/                               # slide-01.png … slide-08.png (2160×2700 2× PNGs)
├── pk-calculator-linkedin-carousel.pdf   # Ready-to-upload 8-page LinkedIn Document PDF
└── linkedin-post-caption.md              # Accompanying post copy
```

### Regenerating after copy or layout edits

```bash
node carousel/render-carousel.mjs
```

### Adapting for a future release (e.g., `v0.2.0`)

1. Capture fresh screenshots into `carousel/captures-v2/` from the newly promoted production URL (or local `vite preview` of the release build).
2. Update `CAPTURES_DIR`, copy, and slide count in `carousel/render-carousel.mjs` (keeping the Obsidian/Porcelain bookend rhythm, typography scale, and `.shot-frame` rules intact).
3. Run `node carousel/render-carousel.mjs` and inspect every rendered `slide-*.png` before exporting the PDF.
4. Keep `carousel/` untracked (or delete with `rm -rf carousel` when finished) so marketing assets stay out of git history.
