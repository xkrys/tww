export interface CalculatorState {
  marches: number;
  rallyCap: number;
  joinCap: number;
  ratioInf: number;
  ratioCav: number;
  ratioArc: number;
  poolInf: number;
  poolCav: number;
  poolArc: number;
}

export const DEFAULT_CALCULATOR_STATE: CalculatorState = {
  marches: 6,
  rallyCap: 0,
  joinCap: 0,
  ratioInf: 10,
  ratioCav: 10,
  ratioArc: 80,
  poolInf: 0,
  poolCav: 0,
  poolArc: 0,
};

export interface BearTrapResult {
  totalMarches: number;
  joiners: number;
  ratioSum: number;
  idealNeed: { inf: number; cav: number; arc: number };
  rally: { inf: number; cav: number; arc: number; total: number };
  joiner: { inf: number; cav: number; arc: number; total: number };
  deployed: { inf: number; cav: number; arc: number };
}

export function calculateBearTrap(calc: CalculatorState): BearTrapResult {
  const totalMarches = Math.max(1, Math.floor(calc.marches));
  const joiners = Math.max(0, totalMarches - 1);
  const ratioSum = calc.ratioInf + calc.ratioCav + calc.ratioArc;
  const normalizedRatio = ratioSum > 0 ? ratioSum : 100;
  const weights = {
    inf: calc.ratioInf / normalizedRatio,
    cav: calc.ratioCav / normalizedRatio,
    arc: calc.ratioArc / normalizedRatio,
  };

  const totalCapacity = calc.rallyCap + joiners * calc.joinCap;
  const idealNeed = {
    inf: Math.round(totalCapacity * weights.inf),
    cav: Math.round(totalCapacity * weights.cav),
    arc: Math.round(totalCapacity * weights.arc),
  };
  const scale = {
    inf: idealNeed.inf > 0 ? Math.min(1, calc.poolInf / idealNeed.inf) : 1,
    cav: idealNeed.cav > 0 ? Math.min(1, calc.poolCav / idealNeed.cav) : 1,
    arc: idealNeed.arc > 0 ? Math.min(1, calc.poolArc / idealNeed.arc) : 1,
  };

  const rally = {
    inf: Math.floor(calc.rallyCap * weights.inf * scale.inf),
    cav: Math.floor(calc.rallyCap * weights.cav * scale.cav),
    arc: Math.floor(calc.rallyCap * weights.arc * scale.arc),
    total: 0,
  };
  rally.total = rally.inf + rally.cav + rally.arc;

  const joiner = {
    inf: Math.floor(calc.joinCap * weights.inf * scale.inf),
    cav: Math.floor(calc.joinCap * weights.cav * scale.cav),
    arc: Math.floor(calc.joinCap * weights.arc * scale.arc),
    total: 0,
  };
  joiner.total = joiner.inf + joiner.cav + joiner.arc;

  return {
    totalMarches,
    joiners,
    ratioSum,
    idealNeed,
    rally,
    joiner,
    deployed: {
      inf: rally.inf + joiners * joiner.inf,
      cav: rally.cav + joiners * joiner.cav,
      arc: rally.arc + joiners * joiner.arc,
    },
  };
}

export function formatNumber(value: number): string {
  return Math.round(Number(value) || 0).toLocaleString("en-US");
}

export function buildLoadoutSummary(calc: CalculatorState): string {
  const result = calculateBearTrap(calc);
  return [
    `[TWW] Bear Trap Loadout (${calc.ratioInf}/${calc.ratioCav}/${calc.ratioArc})`,
    `Own Rally: ${formatNumber(result.rally.inf)} Inf / ${formatNumber(result.rally.cav)} Cav / ${formatNumber(result.rally.arc)} Arc`,
    result.joiners > 0
      ? `Joiners (x${result.joiners}): ${formatNumber(result.joiner.inf)} Inf / ${formatNumber(result.joiner.cav)} Cav / ${formatNumber(result.joiner.arc)} Arc`
      : "",
  ].filter(Boolean).join("\n");
}
