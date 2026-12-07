import {
  type LinearRegimenSimulationResult,
  type RegimenSimulationPoint,
} from './clinicalDosingTypes';
import { isPositiveFinite } from './linearClinicalParams';
import { type MmRegimenSimulationInput } from './michaelisMentenDosingTypes';
import { computeMmTimeTo90SteadyStateHours } from './michaelisMentenSensitivity';
import {
  advanceExtravascularMmInterval,
  advanceScalarInterval,
  MIN_INFUSION_STEPS,
  ZERO_CONC_FLOOR_FACTOR,
} from './rk4Solver';

const DEFAULT_MIN_MM_DOSES = 7;
const DEFAULT_MAX_MM_DOSES = 36;
const CONTINUOUS_INFUSION_SAMPLES = 140;
const INTERMITTENT_SAMPLES_PER_DOSE = 20;
const MAX_CONTINUOUS_HORIZON_HOURS = 2400; // 100 days

function makePoint(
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

function advanceSampledScalarPhase(args: {
  readonly tAbsStart: number;
  readonly localStart: number;
  readonly localEnd: number;
  readonly steps: number;
  readonly cInit: number;
  readonly k0: number;
  readonly vm: number;
  readonly km: number;
  readonly maxStep: number;
  readonly zeroFloor: number;
  readonly onSample: (tAbs: number, cVal: number) => void;
}): number {
  const { tAbsStart, localStart, localEnd, steps, k0, vm, km, maxStep, zeroFloor, onSample } = args;
  let tLocal = localStart;
  let cLocal = args.cInit;
  const span = localEnd - localStart;

  for (let i = 1; i <= steps; i += 1) {
    const nextLocal = localStart + (i / steps) * span;
    const segMax = Math.min(maxStep, Math.max((nextLocal - tLocal) / 4, 1e-9));
    cLocal = advanceScalarInterval({
      tStart: tLocal,
      tEnd: nextLocal,
      cInit: cLocal,
      zeroOrderInputRate: k0,
      config: { vm, km, maxStep: segMax, zeroFloor, stepBudget: { count: 0 } },
    });
    tLocal = nextLocal;
    onSample(tAbsStart + tLocal, cLocal);
  }
  return cLocal;
}

function computeIntervalSummary(
  intervalSamples: readonly { readonly t: number; readonly c: number }[],
  tau: number,
): { readonly peak: number; readonly trough: number; readonly avg: number } {
  if (intervalSamples.length === 0) {
    return { peak: 0, trough: 0, avg: 0 };
  }
  let peak = intervalSamples[0]!.c;
  let trough = intervalSamples[0]!.c;
  let area = 0;
  for (let i = 0; i < intervalSamples.length; i += 1) {
    const cur = intervalSamples[i]!;
    if (cur.c > peak) {
      peak = cur.c;
    }
    if (cur.c < trough) {
      trough = cur.c;
    }
    if (i > 0) {
      const prev = intervalSamples[i - 1]!;
      const dt = cur.t - prev.t;
      if (dt > 0) {
        area += 0.5 * (prev.c + cur.c) * dt;
      }
    }
  }
  return { peak, trough, avg: tau > 0 ? area / tau : peak };
}

function resolveT90Hours(
  provided: number | null | undefined,
  vmaxBase: number,
  kmBase: number,
  vdBase: number,
  activeRateBase: number,
  initialCssBase: number,
): number | null {
  if (isPositiveFinite(provided)) {
    return provided;
  }
  if (activeRateBase > 0 && activeRateBase < vmaxBase) {
    const cSs = (kmBase * activeRateBase) / (vmaxBase - activeRateBase);
    const computed = computeMmTimeTo90SteadyStateHours({
      vmaxBase,
      kmBase,
      vdBase,
      targetCssBase: cSs,
      initialCssBase,
    });
    return isPositiveFinite(computed) ? computed : null;
  }
  return null;
}

/**
 * Deterministic controlled-step RK4 multi-dose simulator for 1-Compartment Michaelis–Menten
 * pharmacokinetics (continuous IV infusion, intermittent IV bolus / rapid oral,
 * intermittent IV infusion split at T_inf, and intermittent extravascular two-ODE with ka).
 */
export function simulateMichaelisMentenRegimen(
  input: MmRegimenSimulationInput,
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

  if (!isPositiveFinite(params.vdBase) || !isPositiveFinite(maintenanceDoseOrRateBase)) {
    return {
      points: [],
      doseTimesDisplay: [],
      horizonDisplay: 0,
      doseCount: 0,
      usedLoadingDose: false,
      steadyStatePeakDisplay: 0,
      steadyStateTroughDisplay: 0,
      steadyStateAvgDisplay: 0,
      firstDosePeakDisplay: 0,
      targetOverlay,
      timeUnit: du.time.label,
      concentrationUnit: du.concentration.label,
      subtitleNote: 'RK4 Michaelis–Menten',
    };
  }

  const vdBase = params.vdBase;
  const vm = params.vmaxBase / vdBase;
  const km = params.kmBase;
  const cInit = Math.max(0, initialConcentrationBase);
  const effectiveLdBase =
    useLoadingDose && isPositiveFinite(loadingDoseBase) ? loadingDoseBase : null;

  if (regimenStyle === 'continuous-infusion') {
    const sf = params.saltFactor; // IV continuous infusion has F = 1
    const activeRateBase = sf * maintenanceDoseOrRateBase;
    const k0 = activeRateBase / vdBase;
    const cSsExact = k0 < vm ? (k0 * km) / (vm - k0) : null;
    const c0 = cInit + (effectiveLdBase !== null ? (sf * effectiveLdBase) / vdBase : 0);

    const t90Hours = resolveT90Hours(
      input.timeTo90SteadyStateHours,
      params.vmaxBase,
      km,
      vdBase,
      activeRateBase,
      cInit,
    );
    const fallbackHorizon = Math.max(5 * (km / vm), 24);
    const horizonHours = Math.min(
      t90Hours !== null ? Math.max(1.65 * t90Hours, 24) : fallbackHorizon,
      MAX_CONTINUOUS_HORIZON_HOURS,
    );

    const timeGridSet = new Set<number>();
    for (let i = 0; i <= CONTINUOUS_INFUSION_SAMPLES; i += 1) {
      timeGridSet.add((i / CONTINUOUS_INFUSION_SAMPLES) * horizonHours);
    }
    if (t90Hours !== null && t90Hours > 0 && t90Hours < horizonHours) {
      timeGridSet.add(t90Hours);
    }
    const sortedTimes = [...timeGridSet].sort((a, b) => a - b);

    const zeroFloor = ZERO_CONC_FLOOR_FACTOR * Math.max(c0, cSsExact ?? 0, km, 1);
    const maxStep = Math.max(horizonHours / 128, 1e-6);
    const points: RegimenSimulationPoint[] = [];
    let tCur = 0;
    let cCur = c0;

    for (const targetTime of sortedTimes) {
      if (targetTime > tCur) {
        const segMax = Math.min(maxStep, Math.max((targetTime - tCur) / 4, 1e-9));
        cCur = advanceScalarInterval({
          tStart: tCur,
          tEnd: targetTime,
          cInit: cCur,
          zeroOrderInputRate: k0,
          config: { vm, km, maxStep: segMax, zeroFloor, stepBudget: { count: 0 } },
        });
        tCur = targetTime;
      }
      points.push(makePoint(tCur, cCur, fromBaseTime, fromBaseConc));
    }

    const ssDisplay = fromBaseConc(cSsExact ?? cCur);
    return {
      points,
      doseTimesDisplay: [0],
      horizonDisplay: fromBaseTime(horizonHours),
      doseCount: 1,
      usedLoadingDose: effectiveLdBase !== null,
      steadyStatePeakDisplay: ssDisplay,
      steadyStateTroughDisplay: ssDisplay,
      steadyStateAvgDisplay: ssDisplay,
      firstDosePeakDisplay: Math.max(fromBaseConc(c0), fromBaseConc(cCur)),
      targetOverlay,
      timeUnit: du.time.label,
      concentrationUnit: du.concentration.label,
      subtitleNote: 'RK4 Michaelis–Menten',
    };
  }

  // Intermittent multi-dose RK4 simulation
  const sf = params.saltFactor * params.bioavailability;
  const tau = isPositiveFinite(input.intervalHours) ? input.intervalHours : 24;
  const t90Hours = resolveT90Hours(
    input.timeTo90SteadyStateHours,
    params.vmaxBase,
    km,
    vdBase,
    (sf * maintenanceDoseOrRateBase) / tau,
    cInit,
  );
  const autoDoses = t90Hours !== null ? Math.ceil((1.65 * t90Hours) / tau) : DEFAULT_MIN_MM_DOSES;
  const doseCount =
    input.doseCount !== undefined && input.doseCount >= 1
      ? Math.round(input.doseCount)
      : Math.max(DEFAULT_MIN_MM_DOSES, Math.min(DEFAULT_MAX_MM_DOSES, autoDoses));

  const tInf =
    params.route === 'iv-infusion' &&
    isPositiveFinite(input.infusionDurationHours) &&
    input.infusionDurationHours < tau
      ? input.infusionDurationHours
      : null;
  const effectiveKaBase =
    params.route === 'extravascular' && isPositiveFinite(params.kaBase) ? params.kaBase : null;
  const zeroFloor =
    ZERO_CONC_FLOOR_FACTOR * Math.max(cInit, (sf * maintenanceDoseOrRateBase) / vdBase, km, 1);

  const points: RegimenSimulationPoint[] = [];
  const doseTimesDisplay: number[] = [];
  let cPre = cInit;
  let gutConcPre = 0;
  let firstDosePeakBase = cPre;
  let finalIntervalSamples: { readonly t: number; readonly c: number }[] = [];

  for (let k = 0; k < doseCount; k += 1) {
    const tStart = k * tau;
    doseTimesDisplay.push(fromBaseTime(tStart));
    const isFinalInterval = k === doseCount - 1;
    if (isFinalInterval) {
      finalIntervalSamples = [];
    }

    const doseMg =
      k === 0 && effectiveLdBase !== null
        ? cInit > 0
          ? maintenanceDoseOrRateBase + effectiveLdBase
          : effectiveLdBase
        : maintenanceDoseOrRateBase;

    const recordSample = (tAbs: number, cVal: number, pushToPoints = true) => {
      if (pushToPoints) {
        points.push(makePoint(tAbs, cVal, fromBaseTime, fromBaseConc));
      }
      if (k === 0 && cVal > firstDosePeakBase) {
        firstDosePeakBase = cVal;
      }
      if (isFinalInterval) {
        finalIntervalSamples.push({ t: tAbs - tStart, c: cVal });
      }
    };

    if (tInf !== null) {
      const inSteps = Math.max(6, Math.round(INTERMITTENT_SAMPLES_PER_DOSE * 0.4));
      const postSteps = Math.max(10, INTERMITTENT_SAMPLES_PER_DOSE - inSteps);
      recordSample(tStart, cPre, k === 0);
      const cEndInf = advanceSampledScalarPhase({
        tAbsStart: tStart,
        localStart: 0,
        localEnd: tInf,
        steps: inSteps,
        cInit: cPre,
        k0: (sf * doseMg) / (vdBase * tInf),
        vm,
        km,
        maxStep: tInf / MIN_INFUSION_STEPS,
        zeroFloor,
        onSample: (tAbs, cVal) => recordSample(tAbs, cVal),
      });
      cPre = advanceSampledScalarPhase({
        tAbsStart: tStart,
        localStart: tInf,
        localEnd: tau,
        steps: postSteps,
        cInit: cEndInf,
        k0: 0,
        vm,
        km,
        maxStep: Math.max((tau - tInf) / 16, 1e-6),
        zeroFloor,
        onSample: (tAbs, cVal) => recordSample(tAbs, cVal),
      });
    } else if (effectiveKaBase !== null) {
      let state: [number, number] = [gutConcPre + (sf * doseMg) / vdBase, cPre];
      let tLocal = 0;
      const maxSegStep = Math.max(tau / 32, 1e-6);
      recordSample(tStart, state[1], k === 0);
      for (let i = 1; i <= INTERMITTENT_SAMPLES_PER_DOSE; i += 1) {
        const nextLocal = (i / INTERMITTENT_SAMPLES_PER_DOSE) * tau;
        state = advanceExtravascularMmInterval({
          tStart: tLocal,
          tEnd: nextLocal,
          stateInit: state,
          ka: effectiveKaBase,
          config: {
            vm,
            km,
            maxStep: Math.min(maxSegStep, Math.max((nextLocal - tLocal) / 4, 1e-9)),
            zeroFloor,
            stepBudget: { count: 0 },
          },
        });
        tLocal = nextLocal;
        recordSample(tStart + tLocal, state[1]);
      }
      gutConcPre = state[0];
      cPre = state[1];
    } else {
      if (k === 0 && cInit > 0) {
        points.push(makePoint(tStart, cPre, fromBaseTime, fromBaseConc));
      }
      const cPost = cPre + (sf * doseMg) / vdBase;
      recordSample(tStart, cPost);
      cPre = advanceSampledScalarPhase({
        tAbsStart: tStart,
        localStart: 0,
        localEnd: tau,
        steps: INTERMITTENT_SAMPLES_PER_DOSE,
        cInit: cPost,
        k0: 0,
        vm,
        km,
        maxStep: Math.max(tau / 32, 1e-6),
        zeroFloor,
        onSample: (tAbs, cVal) => recordSample(tAbs, cVal),
      });
    }
  }

  const finalSummary = computeIntervalSummary(finalIntervalSamples, tau);
  return {
    points,
    doseTimesDisplay,
    horizonDisplay: fromBaseTime(doseCount * tau),
    doseCount,
    usedLoadingDose: effectiveLdBase !== null,
    steadyStatePeakDisplay: fromBaseConc(finalSummary.peak),
    steadyStateTroughDisplay: fromBaseConc(finalSummary.trough),
    steadyStateAvgDisplay: fromBaseConc(finalSummary.avg),
    firstDosePeakDisplay: fromBaseConc(firstDosePeakBase),
    targetOverlay,
    timeUnit: du.time.label,
    concentrationUnit: du.concentration.label,
    subtitleNote: 'RK4 Michaelis–Menten',
  };
}
