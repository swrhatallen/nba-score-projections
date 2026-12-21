import type { MetricSet, Projection } from "./types";

export function parseMetricInput(value: string): number | null {
  const parsed = Number(value.trim().replace(",", "."));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function normalizeEfficiency(value: number): [number, boolean] {
  return value > 10 ? [value / 100, true] : [value, false];
}

export function projectScore(
  home: MetricSet,
  away: MetricSet,
  blendedPace = false,
): Projection {
  const [homeOeff, homeOeffNormalized] = normalizeEfficiency(home.oeff);
  const [awayDeff, awayDeffNormalized] = normalizeEfficiency(away.deff);
  const [awayOeff, awayOeffNormalized] = normalizeEfficiency(away.oeff);
  const [homeDeff, homeDeffNormalized] = normalizeEfficiency(home.deff);
  const homePace = blendedPace ? (home.poss + away.poss) / 2 : home.poss;
  const awayPace = blendedPace ? homePace : away.poss;

  return {
    home: ((homeOeff * homePace) + (awayDeff * homePace)) / 2,
    away: ((awayOeff * awayPace) + (homeDeff * awayPace)) / 2,
    homeNormalized: homeOeffNormalized || awayDeffNormalized,
    awayNormalized: awayOeffNormalized || homeDeffNormalized,
  };
}

export function formatScore(value: number): string {
  return new Intl.NumberFormat("tr-TR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}
