import { useMemo, useState } from 'react';
import { ArrowRight, Pill, SlidersHorizontal } from 'lucide-react';
import { type WorkbenchStageId } from './WorkbenchShell';

export interface LandingStageProps {
  readonly onStartProfileFlow: () => void;
  readonly onStartDirectDosing: () => void;
  readonly onSelectStage: (stage: WorkbenchStageId) => void;
}

const WORKFLOW_STEPS: readonly {
  readonly step: string;
  readonly stage: WorkbenchStageId;
  readonly title: string;
  readonly desc: string;
}[] = [
  {
    step: '01',
    stage: 'input-dose',
    title: 'Input & Dose',
    desc: 'Enter dose, units, and plasma observations or paste CSV data.',
  },
  {
    step: '02',
    stage: 'plot-model-id',
    title: 'Plot & Model ID',
    desc: 'Inspect Linear & Semi-Log curves, AICc ranking, and residuals.',
  },
  {
    step: '03',
    stage: 'parameters-proof',
    title: 'Parameters & Proof',
    desc: 'Review NCA & compartmental estimates with KaTeX derivations.',
  },
  {
    step: '04',
    stage: 'clinical-dosing',
    title: 'Clinical Dosing',
    desc: 'Design Target Css, Peak/Trough, or Michaelis–Menten regimens.',
  },
];

function buildInteractiveCurvePath(
  halfLifeHours: number,
  route: 'iv' | 'oral',
): { readonly linePath: string; readonly areaPath: string } {
  const width = 340;
  const height = 138;
  const padX = 8;
  const padTop = 10;
  const padBottom = 8;
  const innerW = width - padX * 2;
  const innerH = height - padTop - padBottom;
  const tMax = 24;
  const ke = Math.LN2 / halfLifeHours;
  const ka = 0.85;
  const samples = 64;

  const rawPoints: Array<{ t: number; c: number }> = [];
  let peak = 0;
  for (let i = 0; i <= samples; i += 1) {
    const t = (i / samples) * tMax;
    const c =
      route === 'iv'
        ? Math.exp(-ke * t)
        : Math.abs(ka - ke) < 1e-3
          ? ka * t * Math.exp(-ke * t)
          : (ka / (ka - ke)) * (Math.exp(-ke * t) - Math.exp(-ka * t));
    const safeC = Math.max(0, c);
    if (safeC > peak) {
      peak = safeC;
    }
    rawPoints.push({ t, c: safeC });
  }

  const norm = peak > 0 ? peak : 1;
  const coords = rawPoints.map((pt) => {
    const x = padX + (pt.t / tMax) * innerW;
    const y = padTop + (1 - pt.c / norm) * innerH;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const linePath = `M ${coords.join(' L ')}`;
  const baselineY = (padTop + innerH).toFixed(1);
  const startX = padX.toFixed(1);
  const endX = (padX + innerW).toFixed(1);
  const areaPath = `${linePath} L ${endX},${baselineY} L ${startX},${baselineY} Z`;
  return { linePath, areaPath };
}

export function LandingStage({
  onStartProfileFlow,
  onStartDirectDosing,
  onSelectStage,
}: LandingStageProps) {
  const [demoHalfLife, setDemoHalfLife] = useState(6.0);
  const [demoRoute, setDemoRoute] = useState<'iv' | 'oral'>('iv');

  const ke = Math.LN2 / demoHalfLife;
  const { linePath, areaPath } = useMemo(
    () => buildInteractiveCurvePath(demoHalfLife, demoRoute),
    [demoHalfLife, demoRoute],
  );

  return (
    <section className="pk-landing-shell" aria-label="PK Calculator Home" data-testid="landing-page">
      <div className="pk-landing-hero">
        <div className="pk-landing-hero-copy">
          <div>
            <h1 className="pk-landing-headline">
              Model the kinetics,
              <span className="pk-landing-headline-accent">dose with clarity.</span>
            </h1>
            <p className="pk-landing-lead">
              A deterministic client-side pharmacokinetic workbench. Move cleanly from plasma
              concentration–time samples to compartmental fits, hand-verifiable KaTeX proofs, and
              clinical target-to-dose regimens — or jump straight into standalone dosing.
            </p>
          </div>

          <div className="pk-landing-actions">
            <button
              type="button"
              className="md-btn md-btn-filled pk-landing-cta-primary"
              onClick={onStartProfileFlow}
            >
              <SlidersHorizontal size={17} strokeWidth={2.2} aria-hidden="true" />
              Start PK Analysis
              <ArrowRight size={17} strokeWidth={2.2} aria-hidden="true" />
            </button>

            <button
              type="button"
              className="md-btn md-btn-tonal pk-landing-cta-secondary"
              onClick={onStartDirectDosing}
            >
              <Pill size={17} strokeWidth={2.2} aria-hidden="true" />
              Direct Clinical Dosing
            </button>
          </div>
        </div>

        <div className="pk-landing-demo-card">
          <div className="pk-demo-top-row">
            <p className="pk-demo-caption">Try it — drag half-life, watch decay shift</p>
            <div className="pk-demo-route-switch" role="group" aria-label="Preview kinetic route">
              <button
                type="button"
                aria-pressed={demoRoute === 'iv'}
                className={
                  demoRoute === 'iv'
                    ? 'pk-demo-route-btn pk-demo-route-btn-active'
                    : 'pk-demo-route-btn'
                }
                onClick={() => setDemoRoute('iv')}
              >
                IV Bolus
              </button>
              <button
                type="button"
                aria-pressed={demoRoute === 'oral'}
                className={
                  demoRoute === 'oral'
                    ? 'pk-demo-route-btn pk-demo-route-btn-active'
                    : 'pk-demo-route-btn'
                }
                onClick={() => setDemoRoute('oral')}
              >
                Oral
              </button>
            </div>
          </div>

          <div className="pk-demo-readout-row">
            <div className="pk-demo-stat">
              <span className="pk-demo-stat-label">Half-life (t½)</span>
              <span className="pk-demo-stat-value">{demoHalfLife.toFixed(1)} h</span>
            </div>
            <div className="pk-demo-stat">
              <span className="pk-demo-stat-label">Elimination rate (ke)</span>
              <span className="pk-demo-stat-value">{ke.toFixed(3)} h⁻¹</span>
            </div>
            <div className="pk-demo-stat">
              <span className="pk-demo-stat-label">Time to steady state</span>
              <span className="pk-demo-stat-value">
                {(demoHalfLife * 4).toFixed(0)}–{(demoHalfLife * 5).toFixed(0)} h
              </span>
            </div>
          </div>

          <svg
            viewBox="0 0 340 138"
            className="w-full h-auto"
            fill="none"
            aria-label="Interactive pharmacokinetic decay preview"
          >
            <path d={areaPath} fill="currentColor" fillOpacity="0.16" />
            <path
              d={linePath}
              stroke="currentColor"
              strokeWidth="3.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>

          <div className="pk-demo-slider-wrap">
            <input
              type="range"
              min="1.5"
              max="18"
              step="0.5"
              value={demoHalfLife}
              aria-label="Preview half-life in hours"
              className="pk-demo-slider"
              onChange={(event) => setDemoHalfLife(Number(event.target.value))}
            />
            <div className="pk-demo-slider-labels" aria-hidden="true">
              <span>1.5 h (rapid)</span>
              <span>24 h window</span>
              <span>18 h (slow)</span>
            </div>
          </div>
        </div>
      </div>

      <div className="pk-landing-pathways">
        <div className="pk-pathway-card">
          <div>
            <h2 className="pk-pathway-heading">Guided 4-Step PK Analysis Flow</h2>
            <p className="pk-pathway-sub">
              Start with plasma concentration–time samples and step through automatic model
              identification, mathematical proof, and individualized dosing.
            </p>
          </div>

          <div className="pk-step-flow-grid">
            {WORKFLOW_STEPS.map((item) => (
              <button
                key={item.stage}
                type="button"
                className="pk-step-flow-item"
                onClick={() => onSelectStage(item.stage)}
              >
                <span className="pk-step-flow-num">{item.step}</span>
                <span className="pk-step-flow-title">{item.title}</span>
                <span className="pk-step-flow-desc">{item.desc}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="pk-pathway-card pk-pathway-card-direct">
          <div>
            <h2 className="pk-pathway-heading">Direct Clinical Dosing</h2>
            <p className="pk-pathway-sub">
              Already know CL, Vd, or Michaelis–Menten Vmax &amp; Km? Skip sampling curves and
              compute Target Css, Peak/Trough windows, linear dose adjustments, or Phenytoin
              regimens directly.
            </p>
          </div>

          <div>
            <button
              type="button"
              className="md-btn md-btn-filled"
              onClick={onStartDirectDosing}
            >
              Open Clinical Dosing
              <ArrowRight size={15} strokeWidth={2.2} aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
