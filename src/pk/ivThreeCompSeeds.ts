import { type ModelMacroParameters } from './compartmentalTypes';
import { type FeatheringResult } from './feathering';
import { convertPostInterceptToBolusMacro } from './ivInfusionTwoComp';
import {
  deriveThreeCompMacroFromMicro,
  type ThreeCompMacroTuple,
} from './ivThreeCompMath';
import { backScaleSteadyStateIntercept } from './steadyStateMath';
import { type QuantifiablePoint } from './terminalPhase';

function buildMicroFallbackSeeds(args: {
  readonly baseC0: number;
  readonly fastRate: number;
  readonly slowRate: number;
  readonly twoCompBase: ModelMacroParameters | null;
}): readonly ThreeCompMacroTuple[] {
  const { baseC0, fastRate, slowRate, twoCompBase } = args;
  const seeds: ThreeCompMacroTuple[] = [];

  const pushMicro = (
    doseOverVc: number,
    k10: number,
    k12: number,
    k21: number,
    k13: number,
    k31: number,
  ) => {
    const macro = deriveThreeCompMacroFromMicro({ doseOverVc, k10, k12, k21, k13, k31 });
    if (macro) {
      seeds.push([macro.A, macro.alpha, macro.B, macro.beta, macro.C, macro.gamma]);
    }
  };

  // Micro-parameter physiological fallback seeds (mammillary shallow + deep peripheral tissues)
  const kBase = Math.max(slowRate, 1e-3);
  pushMicro(baseC0 * 1.4, kBase * 4.0, kBase * 12.0, kBase * 8.0, kBase * 3.0, kBase * 1.8);
  pushMicro(baseC0 * 2.0, kBase * 8.0, kBase * 30.0, kBase * 16.0, kBase * 6.0, kBase * 2.2);
  pushMicro(baseC0 * 1.15, kBase * 2.2, kBase * 5.0, kBase * 4.5, kBase * 1.5, kBase * 1.5);

  // Direct split seeds anchored on fitted 2-Comp macro solution when available
  if (twoCompBase && twoCompBase.B !== null && twoCompBase.beta !== null) {
    const { A: a2, alpha: alpha2, B: b2, beta: beta2 } = twoCompBase;
    const midFast = Math.sqrt(alpha2 * beta2);
    // Split fast phase into (α, β), retain terminal γ
    seeds.push([0.65 * a2, alpha2 * 2.5, 0.35 * a2 + 0.3 * b2, midFast, 0.7 * b2, beta2 * 0.85]);
    // Split slow phase into (β, γ), retain rapid α
    seeds.push([0.9 * a2, alpha2 * 1.2, 0.7 * b2, beta2 * 2.2, 0.3 * b2, beta2 * 0.4]);
  }

  // Time-span anchored logarithmic rate spread
  const midSpan = Math.sqrt(fastRate * slowRate);
  seeds.push([0.7 * baseC0, fastRate, 0.22 * baseC0, midSpan, 0.08 * baseC0, slowRate]);

  return seeds;
}

/** Deterministic Stage 1 double-Feathering + micro-parameter fallback seeds for 3-Comp IV Bolus. */
export function buildThreeCompBolusSeeds(args: {
  readonly activePoints: readonly QuantifiablePoint[];
  readonly feathering: FeatheringResult;
  readonly oneCompBase: ModelMacroParameters | null;
  readonly twoCompBase: ModelMacroParameters | null;
  readonly steadyStateIntervalHours?: number | null;
}): readonly ThreeCompMacroTuple[] {
  const { activePoints, feathering, oneCompBase, twoCompBase, steadyStateIntervalHours = null } =
    args;
  const tau =
    steadyStateIntervalHours !== null && steadyStateIntervalHours > 0
      ? steadyStateIntervalHours
      : null;
  const seeds: ThreeCompMacroTuple[] = [];

  if (
    feathering.status === 'valid-3comp' &&
    feathering.distributionLineBase &&
    feathering.intermediateLineBase &&
    feathering.terminalLineBase
  ) {
    const aSeed =
      tau !== null
        ? backScaleSteadyStateIntercept(
            feathering.distributionLineBase.intercept,
            feathering.distributionLineBase.rate,
            tau,
          )
        : feathering.distributionLineBase.intercept;
    const bSeed =
      tau !== null
        ? backScaleSteadyStateIntercept(
            feathering.intermediateLineBase.intercept,
            feathering.intermediateLineBase.rate,
            tau,
          )
        : feathering.intermediateLineBase.intercept;
    const cSeed =
      tau !== null
        ? backScaleSteadyStateIntercept(
            feathering.terminalLineBase.intercept,
            feathering.terminalLineBase.rate,
            tau,
          )
        : feathering.terminalLineBase.intercept;
    seeds.push([
      aSeed,
      feathering.distributionLineBase.rate,
      bSeed,
      feathering.intermediateLineBase.rate,
      cSeed,
      feathering.terminalLineBase.rate,
    ]);
  }

  const firstPositive = activePoints.find((pt) => pt.timeHours > 0) ?? activePoints[0];
  const tFirst = Math.max(firstPositive?.timeHours ?? 0.1, 0.02);
  const tLast = Math.max(activePoints[activePoints.length - 1]?.timeHours ?? 24, tFirst * 5);
  const cFirst = Math.max(firstPositive?.concentrationBase ?? 10, 1e-3);
  const baseC0 =
    twoCompBase && twoCompBase.B !== null
      ? twoCompBase.A + twoCompBase.B
      : oneCompBase?.A ?? cFirst * 1.25;
  const slowRate =
    feathering.terminalLineBase?.rate ??
    twoCompBase?.beta ??
    oneCompBase?.alpha ??
    Math.max(1.5 / tLast, 1e-3);
  const fastRate = Math.max(slowRate * 12, Math.min(2.0 / tFirst, 60));

  seeds.push(...buildMicroFallbackSeeds({ baseC0, fastRate, slowRate, twoCompBase }));
  return seeds;
}

/** Deterministic Stage 1 double-Feathering + micro-parameter fallback seeds for 3-Comp IV Infusion. */
export function buildThreeCompInfusionSeeds(args: {
  readonly activePoints: readonly QuantifiablePoint[];
  readonly tInfBase: number;
  readonly feathering: FeatheringResult | null;
  readonly oneCompBase: ModelMacroParameters | null;
  readonly twoCompBase: ModelMacroParameters | null;
  readonly steadyStateIntervalHours?: number | null;
}): readonly ThreeCompMacroTuple[] {
  const {
    activePoints,
    tInfBase,
    feathering,
    oneCompBase,
    twoCompBase,
    steadyStateIntervalHours = null,
  } = args;
  const tau =
    steadyStateIntervalHours !== null && steadyStateIntervalHours > 0
      ? steadyStateIntervalHours
      : null;
  const seeds: ThreeCompMacroTuple[] = [];

  if (
    feathering?.status === 'valid-3comp' &&
    feathering.distributionLineBase &&
    feathering.intermediateLineBase &&
    feathering.terminalLineBase
  ) {
    const aBolusRaw = convertPostInterceptToBolusMacro(
      feathering.distributionLineBase.intercept,
      feathering.distributionLineBase.rate,
      tInfBase,
    );
    const bBolusRaw = convertPostInterceptToBolusMacro(
      feathering.intermediateLineBase.intercept,
      feathering.intermediateLineBase.rate,
      tInfBase,
    );
    const cBolusRaw = convertPostInterceptToBolusMacro(
      feathering.terminalLineBase.intercept,
      feathering.terminalLineBase.rate,
      tInfBase,
    );
    const aBolus =
      tau !== null
        ? backScaleSteadyStateIntercept(aBolusRaw, feathering.distributionLineBase.rate, tau)
        : aBolusRaw;
    const bBolus =
      tau !== null
        ? backScaleSteadyStateIntercept(bBolusRaw, feathering.intermediateLineBase.rate, tau)
        : bBolusRaw;
    const cBolus =
      tau !== null
        ? backScaleSteadyStateIntercept(cBolusRaw, feathering.terminalLineBase.rate, tau)
        : cBolusRaw;
    if (aBolus > 0 && bBolus > 0 && cBolus > 0) {
      seeds.push([
        aBolus,
        feathering.distributionLineBase.rate,
        bBolus,
        feathering.intermediateLineBase.rate,
        cBolus,
        feathering.terminalLineBase.rate,
      ]);
    }
  }

  const tLast = Math.max(activePoints[activePoints.length - 1]?.timeHours ?? 24, tInfBase * 3);
  const maxConc = Math.max(...activePoints.map((pt) => pt.concentrationBase), 1e-3);
  const baseC0 =
    twoCompBase && twoCompBase.B !== null
      ? twoCompBase.A + twoCompBase.B
      : oneCompBase?.A ?? maxConc * 1.5;
  const slowRate =
    feathering?.terminalLineBase?.rate ??
    twoCompBase?.beta ??
    oneCompBase?.alpha ??
    Math.max(1.5 / tLast, 1e-3);
  const fastRate = Math.max(slowRate * 12, Math.min(3.0 / Math.max(tInfBase, 0.1), 40));

  seeds.push(...buildMicroFallbackSeeds({ baseC0, fastRate, slowRate, twoCompBase }));
  return seeds;
}
