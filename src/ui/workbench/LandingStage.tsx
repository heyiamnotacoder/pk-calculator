import { useMemo, useState } from 'react';
import { ArrowRight, Pill, SlidersHorizontal } from 'lucide-react';
import { ConnectedButtonGroup } from '../components/ConnectedButtonGroup';

export interface LandingStageProps {
  readonly onStartProfileFlow: () => void;
  readonly onStartDirectDosing: () => void;
}

/** The guided flow, explained once. The hero buttons are the only way in. */
const WORKFLOW_STEPS: readonly {
  readonly title: string;
  readonly desc: string;
}[] = [
  {
    title: 'Input & Dose',
    desc: 'Dose, units and plasma observations, typed or pasted from CSV.',
  },
  {
    title: 'Plot & Model ID',
    desc: 'Linear and semi-log curves with AICc ranking and residuals.',
  },
  {
    title: 'Parameters & Proof',
    desc: 'NCA and compartmental estimates with KaTeX derivations.',
  },
  {
    title: 'Clinical Dosing',
    desc: 'Target Css, peak and trough, or Michaelis–Menten regimens.',
  },
];

const PILLARS: readonly { readonly title: string; readonly desc: string }[] = [
  {
    title: 'Stays on your device',
    desc: 'No server and no upload. Patient concentrations never leave the tab.',
  },
  {
    title: 'Same answer every time',
    desc: 'Deterministic feathering and Levenberg–Marquardt fits, no random starts.',
  },
  {
    title: 'Every number explained',
    desc: 'Each metric opens to its formula with your values substituted.',
  },
];

type DemoRoute = 'iv' | 'oral';

const DEMO_ROUTE_OPTIONS: readonly { readonly value: DemoRoute; readonly label: string }[] = [
  { value: 'iv', label: 'IV Bolus' },
  { value: 'oral', label: 'Oral' },
];

/* The curve is drawn in a wide, short box and stretched to the viewport (non-scaling stroke). */
const CURVE_WIDTH = 1000;
const CURVE_HEIGHT = 320;
const CURVE_WINDOW_HOURS = 24;
const DEMO_KA_PER_HOUR = 0.85;

function buildDemoCurvePath(
  halfLifeHours: number,
  route: DemoRoute,
): { readonly linePath: string; readonly areaPath: string } {
  const ke = Math.LN2 / halfLifeHours;
  const ka = DEMO_KA_PER_HOUR;
  const samples = 96;
  const top = 8;

  const points: Array<{ t: number; c: number }> = [];
  let peak = 0;
  for (let i = 0; i <= samples; i += 1) {
    const t = (i / samples) * CURVE_WINDOW_HOURS;
    const c =
      route === 'iv'
        ? Math.exp(-ke * t)
        : Math.abs(ka - ke) < 1e-3
          ? ka * t * Math.exp(-ke * t)
          : (ka / (ka - ke)) * (Math.exp(-ke * t) - Math.exp(-ka * t));
    const safeC = Math.max(0, c);
    peak = Math.max(peak, safeC);
    points.push({ t, c: safeC });
  }

  const norm = peak > 0 ? peak : 1;
  const coords = points.map((pt) => {
    const x = (pt.t / CURVE_WINDOW_HOURS) * CURVE_WIDTH;
    const y = top + (1 - pt.c / norm) * (CURVE_HEIGHT - top);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const linePath = `M ${coords.join(' L ')}`;
  const areaPath = `${linePath} L ${CURVE_WIDTH},${CURVE_HEIGHT} L 0,${CURVE_HEIGHT} Z`;
  return { linePath, areaPath };
}

export function LandingStage({ onStartProfileFlow, onStartDirectDosing }: LandingStageProps) {
  const [demoHalfLife, setDemoHalfLife] = useState(6.0);
  const [demoRoute, setDemoRoute] = useState<DemoRoute>('iv');

  const ke = Math.LN2 / demoHalfLife;
  const { linePath, areaPath } = useMemo(
    () => buildDemoCurvePath(demoHalfLife, demoRoute),
    [demoHalfLife, demoRoute],
  );

  return (
    <section className="pk-landing-shell" aria-label="PK Calculator Home" data-testid="landing-page">
      <div className="pk-landing-hero">
        <div className="pk-landing-hero-copy">
          <h1 className="pk-landing-headline">
            Read the curve. <span className="pk-landing-headline-accent">Trust the dose.</span>
          </h1>
          <p className="pk-landing-lead">
            Fit, prove and dose from one concentration–time profile. Every calculation runs
            privately in your browser.
          </p>
          <div className="pk-landing-actions">
            <button
              type="button"
              className="md-btn md-btn-filled pk-landing-cta"
              onClick={onStartProfileFlow}
            >
              <SlidersHorizontal size={17} strokeWidth={2.2} aria-hidden="true" />
              Start PK Analysis
              <ArrowRight size={17} strokeWidth={2.2} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="md-btn md-btn-outlined pk-landing-cta"
              onClick={onStartDirectDosing}
            >
              <Pill size={17} strokeWidth={2.2} aria-hidden="true" />
              Direct Clinical Dosing
            </button>
          </div>
        </div>

        <svg
          className="pk-landing-curve"
          viewBox={`0 0 ${CURVE_WIDTH} ${CURVE_HEIGHT}`}
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <path className="pk-landing-curve-area" d={areaPath} />
          <path className="pk-landing-curve-line" d={linePath} vectorEffect="non-scaling-stroke" />
        </svg>

        <div className="pk-landing-dock">
          <ConnectedButtonGroup
            label="Preview kinetic route"
            options={DEMO_ROUTE_OPTIONS}
            value={demoRoute}
            onChange={setDemoRoute}
          />
          <label className="pk-landing-slider-field">
            <span>Half-life</span>
            <input
              type="range"
              min="1.5"
              max="18"
              step="0.5"
              value={demoHalfLife}
              aria-label="Preview half-life in hours"
              className="pk-landing-slider"
              onChange={(event) => setDemoHalfLife(Number(event.target.value))}
            />
          </label>
          <dl className="pk-landing-readouts">
            <div>
              <dt>t½</dt>
              <dd>{demoHalfLife.toFixed(1)} h</dd>
            </div>
            <div>
              <dt>k<sub>e</sub></dt>
              <dd>{ke.toFixed(3)} h⁻¹</dd>
            </div>
            <div>
              <dt>Steady state</dt>
              <dd>
                {(demoHalfLife * 4).toFixed(0)}–{(demoHalfLife * 5).toFixed(0)} h
              </dd>
            </div>
          </dl>
        </div>
      </div>

      <div className="pk-landing-band">
        <h2 className="pk-landing-band-heading">Four stages from raw samples to a regimen</h2>
        <ol className="pk-step-flow-grid">
          {WORKFLOW_STEPS.map((item) => (
            <li key={item.title} className="pk-step-flow-item">
              <span className="pk-step-flow-title">{item.title}</span>
              <span className="pk-step-flow-desc">{item.desc}</span>
            </li>
          ))}
        </ol>
        <div className="pk-landing-pillars">
          {PILLARS.map((pillar) => (
            <div key={pillar.title}>
              <h3 className="pk-landing-pillar-title">{pillar.title}</h3>
              <p className="pk-landing-pillar-desc">{pillar.desc}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
