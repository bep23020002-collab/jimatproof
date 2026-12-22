// Per-use measurement and verification. Each time the air conditioner was used is one
// sample, so a few days give enough samples to test. Weather is taken into account:
// an hour at 33 °C needs more cooling than an hour at 27 °C.

import { type Window, meterDay, windowById } from "./days";
import { mean, round } from "./readings";
import type { Session } from "./sessions";
import { linearFit, median, permutationTest } from "./stats";
import { type WeatherData, meanTemp, rainBetween } from "./weather";

export type UseMetric = "avgW" | "minutes" | "kwh";

export const USE_METRIC: Record<UseMetric, { label: string; unit: string; how: string }> = {
  avgW: {
    label: "average power while in use",
    unit: "W",
    how: "kWh of the use ÷ its length (thermostat pauses included). A higher temperature setting makes the compressor pause more, so this drops.",
  },
  minutes: { label: "minutes per use", unit: "min", how: "From the first run to the last run of the use. A timer or switching off sooner makes this drop." },
  kwh: { label: "kWh per use", unit: "kWh", how: "Energy of the whole use. Drops if the use is shorter or less intense." },
};

export interface Use {
  id: string;
  start: number;
  end: number;
  day: string;
  minutes: number;
  onMinutes: number;
  kwh: number;
  avgW: number;
  tempC: number | null;
  rainMm: number | null;
}

export function toUses(sessions: Session[], weather: WeatherData | null): Use[] {
  return sessions.map((s) => {
    const hours = Math.max(1 / 60, s.minutes / 60);
    const t = meanTemp(weather, s.start, s.end);
    const r = rainBetween(weather, s.start, s.end);
    return {
      id: new Date(s.start).toISOString(),
      start: s.start,
      end: s.end,
      day: meterDay(s.start),
      minutes: s.minutes,
      onMinutes: s.onMinutes,
      kwh: s.kwh,
      avgW: round((s.kwh * 1000) / hours, 0),
      tempC: t === null ? null : round(t, 1),
      rainMm: r === null ? null : round(r, 1),
    };
  });
}

/** Does a use start inside the window (local hours, measured from the meter-day start)? */
export function inWindow(u: Use, w: Window): boolean {
  if (w.id === "all") return true;
  const dayStart = Date.parse(`${u.day}T00:00:00Z`) - 8 * 3_600_000; // local midnight of the meter-day date
  const h = (u.start - dayStart) / 3_600_000;
  return h >= w.fromHour && h < w.toHour;
}

export interface UsePlan {
  /** When the owner made the change (epoch ms). */
  actionAt: number;
  windowId: string;
  metric: UseMetric;
  /** Predicted change, percent less (e.g. 15). */
  predictedPct?: number | null;
  minUses?: number;
  /** Permutation-test shuffles (default 20,000; fewer for large simulations). */
  iterations?: number;
}

export type UseOverall = "verified" | "likely" | "not_verified" | "waiting" | "inconclusive";

export interface UseRow extends Use {
  side: "before" | "after";
  value: number;
  /** Weather-adjusted value: actual ÷ what normal days predict at this temperature (1 = as usual). */
  adjusted: number | null;
  lower?: boolean;
}

export interface UseResult {
  plan: UsePlan & { windowLabel: string; metricLabel: string; unit: string };
  rows: UseRow[];
  weatherModel: { a: number; b: number; r2: number; n: number } | null;
  weatherAdjusted: boolean;
  medianBefore: number | null;
  medianAfter: number | null;
  /** Change of the compared value, percent (negative = less). */
  changePct: number | null;
  test: { observed: number; p: number; iterations: number } | null;
  overall: UseOverall;
  rule: string;
  notes: string[];
}

export function verifyUses(uses: Use[], plan: UsePlan): UseResult {
  const w = windowById(plan.windowId);
  const meta = USE_METRIC[plan.metric];
  const minUses = plan.minUses ?? 3;
  const inW = uses.filter((u) => inWindow(u, w));
  // A use that was running when the change was made belongs to neither side.
  const before = inW.filter((u) => u.end <= plan.actionAt);
  const after = inW.filter((u) => u.start >= plan.actionAt);
  const notes: string[] = [];
  const val = (u: Use) => (plan.metric === "avgW" ? u.avgW : plan.metric === "minutes" ? u.minutes : u.kwh);

  // Weather model on normal days only: value = a + b × outdoor °C. Used if it explains something.
  let model: UseResult["weatherModel"] = null;
  const withT = before.filter((u) => u.tempC !== null);
  if (plan.metric !== "minutes" && withT.length >= 4) {
    const fit = linearFit(withT.map((u) => u.tempC as number), withT.map(val));
    if (fit && fit.b > 0 && fit.r2 >= 0.2) model = fit;
  }
  const adjusted = (u: Use) => {
    if (!model || u.tempC === null) return null;
    const expected = model.a + model.b * u.tempC;
    return expected > 0 ? round(val(u) / expected, 3) : null;
  };
  const useAdj = model !== null && [...before, ...after].every((u) => adjusted(u) !== null);
  if (plan.metric !== "minutes")
    notes.push(
      useAdj
        ? `Weather-adjusted: on normal days ${meta.label} rose about ${round(model!.b, 1)} ${meta.unit} per °C outside (R² ${round(model!.r2, 2)}, ${model!.n} uses), so each use is compared with what a normal use would need at its own temperature.`
        : "Not weather-adjusted: normal days do not show a clear link with outdoor temperature yet, so raw values are compared.",
    );
  const cmp = (u: Use) => (useAdj ? (adjusted(u) as number) : val(u));
  const bVals = before.map(cmp);
  const aVals = after.map(cmp);
  const medB = bVals.length ? median(bVals) : null;
  const medA = aVals.length ? median(aVals) : null;

  const rows: UseRow[] = [
    ...before.map((u) => ({ ...u, side: "before" as const, value: val(u), adjusted: adjusted(u) })),
    ...after.map((u) => ({ ...u, side: "after" as const, value: val(u), adjusted: adjusted(u), lower: medB !== null ? cmp(u) < medB : undefined })),
  ];

  let overall: UseOverall;
  let test: UseResult["test"] = null;
  let changePct: number | null = null;
  if (before.length < 3) {
    overall = "inconclusive";
    notes.push(`Need at least 3 normal uses in this window before the change; have ${before.length}.`);
  } else if (after.length < minUses) {
    overall = "waiting";
    notes.push(`${after.length} of ${minUses} uses after the change so far.`);
  } else {
    test = permutationTest(bVals, aVals, plan.iterations ?? 20_000);
    changePct = medB ? round(((medA! - medB) / medB) * 100, 1) : null;
    const afterDays = new Set(after.map((u) => u.day)).size;
    if (test.p < 0.05 && changePct !== null && changePct <= -10 && afterDays >= 2) overall = "verified";
    else if (test.p < 0.2 && changePct !== null && changePct <= -10) {
      overall = "likely";
      if (afterDays < 2) notes.push("All uses after the change are from one day; a second day is needed to call it verified.");
    } else overall = "not_verified";
  }
  return {
    plan: { ...plan, windowLabel: w.label, metricLabel: meta.label, unit: meta.unit },
    rows,
    weatherModel: model ? { a: round(model.a, 2), b: round(model.b, 2), r2: round(model.r2, 3), n: model.n } : null,
    weatherAdjusted: useAdj,
    medianBefore: medB === null ? null : round(medB, 3),
    medianAfter: medA === null ? null : round(medA, 3),
    changePct,
    test: test ? { observed: round(test.observed, 3), p: round(test.p, 4), iterations: test.iterations } : null,
    overall,
    rule: "Verified = uses after the change are at least 10% lower (median), a permutation test gives p < 0.05, and they come from at least 2 days. Likely = at least 10% lower with p < 0.2.",
    notes,
  };
}

/** Average of a list, rounded; NaN-safe helper for the UI. */
export function avg(v: number[]): number | null {
  return v.length ? round(mean(v), 2) : null;
}
