// The six landing-page redesign trials shown in the design-trials deck.
//
// `number` is the label printed on the slides; the slides name no model or skill.
// Order: Opus, then Fable, then Astra, and within each model the Claude design
// skill before the Gemini one. `build` is the folder each branch was
// built into under dist/ (`vite build --base=/<build>/ --outDir dist/<build>`),
// served by `vite preview` on port 4173. `cropHeight` is how much of the page
// (CSS px at a 1440 px viewport) the slide shows; it ends on a section boundary.
import path from 'node:path';

export const CAPTURE_VIEWPORT = { width: 1440, height: 900 };
export const CAPTURES_DIR = path.resolve('carousel/captures-design-trials');

export const DESIGN_TRIALS = [
  { number: 1, build: 'b6', branch: 'claude-frontend-trial', cropHeight: 1514 },
  { number: 2, build: 'b7', branch: 'design/gemini-frontend-trial', cropHeight: 1150 },
  { number: 3, build: 'b2', branch: 'fable-claude-frontend-trial', cropHeight: 966 },
  { number: 4, build: 'b3', branch: 'fable-gemini-frontend-trial', cropHeight: 1630 },
  { number: 5, build: 'b4', branch: 'codex/astra-design-claude-skill', cropHeight: 977 },
  { number: 6, build: 'b5', branch: 'astra-frontend-design', cropHeight: 1182 },
];

export const captureFile = (trial) => `design-${trial.number}.png`;
