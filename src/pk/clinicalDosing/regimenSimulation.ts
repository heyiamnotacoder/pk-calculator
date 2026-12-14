import {
  type LinearRegimenSimulationInput,
  type LinearRegimenSimulationResult,
  type RegimenSimulationPoint,
} from './clinicalDosingTypes';
import { getTerminalApproximationPk } from './terminalApproximation';
import { evaluateBatemanFactor } from '../compartmental/curveEvaluation';
import { computeIntermittentSteadyStateExtrema } from './linearDosingHelpers';

const DEFAULT_MIN_DOSES = 5;
const DEFAULT_MAX_DOSES = 12;
const SAMPLES_PER_INTERMITTENT_SEGMENT = 28;
const CONTINUOUS_INFUSION_SAMPLES = 140;

export function makeRegimenPoint(
  timeHours: number,
  concBase: number,
  fromBaseTime: (h: number) => number,
  fromBaseConc: (c: number) => number,
): RegimenSimulationPoint {
  const safeBase = Number.isFinite(concBase) ? Math.max(0, concBase) : 0;
  return {
    timeHours,
    timeDisplay: fromBaseTime(timeHours),
    concentrationBase: safeBase,
    concentrationDisplay: fromBaseConc(safeBase),
  };
}

/**
 * Deterministic exact analytical multi-dose superposition simulator for linear 1-compartment
 * pharmacokinetics (continuous IV infusion, intermittent IV bolus, intermittent IV infusion,
 * and intermittent extravascular with first-order absorption ka).
 */
export function simulateLinearRegimen(
  input: LinearRegimenSimulationInput,
): LinearRegimenSimulationResult {
  const {
    params,
    regimenStyle,
    maintenanceDoseOrRateBase,
    useLoadingDose,
    loadingDoseBase,
    initialConcentrationBase = 0,
    targetOverlay,
  } = input;

  const du = params.displayUnits;
  const fromBaseTime = du.time.fromBase;
  const fromBaseConc = du.concentration.fromBase;
  const { clBase, vdBase, keBase, tHalfBase } = getTerminalApproximationPk(params);
  const { bioavailability, kaBase, route } = params;

  const effectiveLdBase =
    useLoadingDose &&
    loadingDoseBase !== undefined &&
    loadingDoseBase !== null &&
    Number.isFinite(loadingDoseBase) &&
    loadingDoseBase > 0
      ? loadingDoseBase
      : null;

  if (regimenStyle === 'continuous-infusion') {
    const horizonHours = Math.max(6 * tHalfBase, 1e-6);
    const cSsBase = maintenanceDoseOrRateBase / clBase;
    const ldJumpBase = effectiveLdBase !== null ? effectiveLdBase / vdBase : 0;
    const c0Base = Math.max(0, initialConcentrationBase) + ldJumpBase;

    const evalConc = (t: number): number => {
      const decay = Math.exp(-keBase * t);
      return c0Base * decay + cSsBase * (1 - decay);
    };

    // Include exact 4*tHalf and 5*tHalf timestamps so steady-state milestones are exact samples
    const timeGridSet = new Set<number>();
    for (let i = 0; i <= CONTINUOUS_INFUSION_SAMPLES; i += 1) {
      timeGridSet.add((i / CONTINUOUS_INFUSION_SAMPLES) * horizonHours);
    }
    timeGridSet.add(4 * tHalfBase);
    timeGridSet.add(5 * tHalfBase);
    const sortedTimes = [...timeGridSet].sort((a, b) => a - b);

    const points = sortedTimes.map((t) => makeRegimenPoint(t, evalConc(t), fromBaseTime, fromBaseConc));
    const ssDisplay = fromBaseConc(cSsBase);

    return {
      points,
      doseTimesDisplay: [0],
      horizonDisplay: fromBaseTime(horizonHours),
      doseCount: 1,
      usedLoadingDose: effectiveLdBase !== null,
      steadyStatePeakDisplay: ssDisplay,
      steadyStateTroughDisplay: ssDisplay,
      steadyStateAvgDisplay: ssDisplay,
      firstDosePeakDisplay: Math.max(fromBaseConc(c0Base), ssDisplay),
      targetOverlay,
      timeUnit: du.time.label,
      concentrationUnit: du.concentration.label,
    };
  }

  // Intermittent regimen
  const tau = input.intervalHours && input.intervalHours > 0 ? input.intervalHours : tHalfBase;
  const autoDoses = Math.ceil((5.5 * tHalfBase) / tau);
  const doseCount =
    input.doseCount && input.doseCount >= 1
      ? Math.round(input.doseCount)
      : Math.max(DEFAULT_MIN_DOSES, Math.min(DEFAULT_MAX_DOSES, autoDoses));
  const horizonHours = doseCount * tau;

  const tInf =
    route === 'iv-infusion' &&
    input.infusionDurationHours !== undefined &&
    input.infusionDurationHours !== null &&
    input.infusionDurationHours > 0 &&
    input.infusionDurationHours < tau
      ? input.infusionDurationHours
      : null;

  const effectiveKaBase = route === 'extravascular' && kaBase !== null && kaBase > 0 ? kaBase : null;

  const points: RegimenSimulationPoint[] = [];
  const doseTimesDisplay: number[] = [];

  let cPre = Math.max(0, initialConcentrationBase);
  let gutPreMg = 0;
  let firstDosePeakBase = cPre;

  for (let k = 0; k < doseCount; k += 1) {
    const tStart = k * tau;
    doseTimesDisplay.push(fromBaseTime(tStart));

    // When starting from an existing steady-state baseline (e.g., Dose Adjustment with catch-up boost),
    // the catch-up boost is added on top of the first maintenance dose; when starting from 0, LD replaces MD at t = 0.
    const doseMg =
      k === 0 && effectiveLdBase !== null
        ? initialConcentrationBase > 0
          ? maintenanceDoseOrRateBase + effectiveLdBase
          : effectiveLdBase
        : maintenanceDoseOrRateBase;

    if (tInf !== null) {
      // Intermittent IV Infusion over [tStart, tStart + tInf], then post-infusion decay over [tStart + tInf, tStart + tau]
      const rateMgPerH = doseMg / tInf;
      const cInfAsymptote = (bioavailability * rateMgPerH) / clBase;
      const inSteps = Math.max(8, Math.round(SAMPLES_PER_INTERMITTENT_SEGMENT * 0.4));
      const postSteps = Math.max(12, SAMPLES_PER_INTERMITTENT_SEGMENT - inSteps);

      for (let i = 0; i <= inSteps; i += 1) {
        if (k > 0 && i === 0) {
          continue;
        }
        const s = (i / inSteps) * tInf;
        const c = cPre * Math.exp(-keBase * s) + cInfAsymptote * -Math.expm1(-keBase * s);
        points.push(makeRegimenPoint(tStart + s, c, fromBaseTime, fromBaseConc));
        if (k === 0 && c > firstDosePeakBase) {
          firstDosePeakBase = c;
        }
      }

      const cAtEndInf = cPre * Math.exp(-keBase * tInf) + cInfAsymptote * -Math.expm1(-keBase * tInf);
      if (k === 0 && cAtEndInf > firstDosePeakBase) {
        firstDosePeakBase = cAtEndInf;
      }

      const postDur = tau - tInf;
      for (let i = 1; i <= postSteps; i += 1) {
        const u = (i / postSteps) * postDur;
        const c = cAtEndInf * Math.exp(-keBase * u);
        points.push(makeRegimenPoint(tStart + tInf + u, c, fromBaseTime, fromBaseConc));
      }

      cPre = cAtEndInf * Math.exp(-keBase * postDur);
    } else if (effectiveKaBase !== null) {
      // Exact two-state extravascular recurrence (gut amount + central concentration via Bateman factor)
      const gutPostMg = gutPreMg + bioavailability * doseMg;
      const doseOverVd = gutPostMg / vdBase;
      const steps = SAMPLES_PER_INTERMITTENT_SEGMENT;

      for (let i = 0; i <= steps; i += 1) {
        if (k > 0 && i === 0) {
          continue;
        }
        const s = (i / steps) * tau;
        const c =
          cPre * Math.exp(-keBase * s) +
          doseOverVd * evaluateBatemanFactor(effectiveKaBase, keBase, s);
        points.push(makeRegimenPoint(tStart + s, c, fromBaseTime, fromBaseConc));
        if (k === 0 && c > firstDosePeakBase) {
          firstDosePeakBase = c;
        }
      }

      cPre =
        cPre * Math.exp(-keBase * tau) +
        doseOverVd * evaluateBatemanFactor(effectiveKaBase, keBase, tau);
      gutPreMg = gutPostMg * Math.exp(-effectiveKaBase * tau);
    } else {
      // IV Bolus (or rapid-absorption extravascular approximation)
      if (k === 0 && initialConcentrationBase > 0) {
        points.push(makeRegimenPoint(tStart, cPre, fromBaseTime, fromBaseConc));
      }
      const cPost = cPre + (bioavailability * doseMg) / vdBase;
      if (k === 0 && cPost > firstDosePeakBase) {
        firstDosePeakBase = cPost;
      }

      const steps = SAMPLES_PER_INTERMITTENT_SEGMENT;
      for (let i = 0; i <= steps; i += 1) {
        const s = (i / steps) * tau;
        const c = cPost * Math.exp(-keBase * s);
        points.push(makeRegimenPoint(tStart + s, c, fromBaseTime, fromBaseConc));
      }

      cPre = cPost * Math.exp(-keBase * tau);
    }
  }

  const extrema = computeIntermittentSteadyStateExtrema(
    params,
    maintenanceDoseOrRateBase,
    tau,
    tInf,
  );

  return {
    points,
    doseTimesDisplay,
    horizonDisplay: fromBaseTime(horizonHours),
    doseCount,
    usedLoadingDose: effectiveLdBase !== null,
    steadyStatePeakDisplay: fromBaseConc(extrema.peakBase),
    steadyStateTroughDisplay: fromBaseConc(extrema.troughBase),
    steadyStateAvgDisplay: fromBaseConc(extrema.avgBase),
    firstDosePeakDisplay: fromBaseConc(firstDosePeakBase),
    targetOverlay,
    timeUnit: du.time.label,
    concentrationUnit: du.concentration.label,
  };
}
