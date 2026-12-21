// Measurement and verification (M&V): did the change actually save energy?
// Compares "normal" days before the change with days after it, in the same time
// window, using only meter readings. Rules are simple enough to show on screen.

import type { DayStats } from "./days";
import { mean, round, sd } from "./readings";

export type Metric = "applianceKwh" | "onHours";

export const METRIC_LABEL: Record<Metric, string> = {
  applianceKwh: "kWh used by the appliance",
  onHours: "hours running",
};

export interface MvPlan {
  /** First meter day after the change (the change was made before this day's window). */
  actionDay: string;
  windowId: string;
  metric: Metric;
  /** Days before actionDay to use as the baseline (default: all available). */
  baselineDays?: number;
  /** Ignore days whose window has less data than this (0–1). */
  minCoverage?: number;
  /** What the agent predicted the change would save per day, in metric units. */
  predictedSavingPerDay?: number;
  /** Days left out of both sides, e.g. the day the change was made part-way through the window. */
  excludeDays?: string[];
}

export type DayVerdict = "saved" | "not_saved" | "no_data" | "not_judged";

export interface MvDay {
  day: string;
  value: number | null;
  coverage: number;
  /** Reporting days only: change against the baseline average (negative = less). */
  change?: number;
  verdict?: DayVerdict;
  /** Days excluded from the baseline or the result, and why. */
  excluded?: string;
}

export type Overall = "verified" | "partly" | "not_verified" | "waiting" | "inconclusive";

export interface MvResult {
  plan: Required<Omit<MvPlan, "predictedSavingPerDay" | "excludeDays">> & { predictedSavingPerDay: number | null; excludeDays: string[] };
  baseline: { days: MvDay[]; n: number; mean: number | null; sd: number | null; min: number | null; max: number | null };
  reporting: { days: MvDay[]; n: number; mean: number | null };
  /** A reporting day counts as "saved" when it is below this value (null until there are 2 normal days). */
  threshold: number | null;
  thresholdRule: string;
  overall: Overall;
  /** Baseline average minus reporting average, per day (metric units). Null until there is a reporting day. */
  measuredSavingPerDay: number | null;
  /** Measured saving as a share of the baseline average. */
  measuredSavingPct: number | null;
  notes: string[];
}

const MIN_EFFECT: Record<Metric, number> = { applianceKwh: 0.1, onHours: 0.25 };

export function verify(days: DayStats[], plan: MvPlan): MvResult {
  const minCoverage = plan.minCoverage ?? 0.8;
  const skip = new Set(plan.excludeDays ?? []);
  const sorted = [...days].filter((d) => !skip.has(d.day)).sort((a, b) => a.day.localeCompare(b.day));
  const value = (d: DayStats): MvDay => {
    const w = d.windows[plan.windowId];
    if (!w) return { day: d.day, value: null, coverage: 0, excluded: "no data" };
    const v = w[plan.metric];
    if (w.coverage < minCoverage)
      return { day: d.day, value: round(v, 3), coverage: w.coverage, excluded: `only ${Math.round(w.coverage * 100)}% of readings` };
    return { day: d.day, value: round(v, 3), coverage: w.coverage };
  };

  let before = sorted.filter((d) => d.day < plan.actionDay).map(value);
  if (plan.baselineDays) before = before.slice(-plan.baselineDays);
  const after = sorted.filter((d) => d.day >= plan.actionDay).map(value);

  const base = before.filter((d) => !d.excluded && d.value !== null).map((d) => d.value as number);
  const notes: string[] = [];
  const bMean = mean(base);
  const bSd = sd(base);
  const bMin = base.length ? Math.min(...base) : NaN;
  const bMax = base.length ? Math.max(...base) : NaN;

  // A day counts as a saving only if it is lower than EVERY normal day and also
  // clearly below the average (2 standard deviations, 15 %, or a minimum effect,
  // whichever is largest). With only a few normal days this is deliberately strict.
  const margin = Math.max(Number.isFinite(bSd) ? 2 * bSd : 0, 0.15 * bMean, MIN_EFFECT[plan.metric]);
  const threshold = Math.min(bMin, bMean - margin);
  const thresholdRule =
    `below the lowest normal day (${fmt(bMin)}) and at least ${fmt(margin)} under the normal average (${fmt(bMean)})`;

  const judged = base.length >= 2;
  const reporting: MvDay[] = after.map((d) => {
    if (d.excluded || d.value === null) return { ...d, verdict: "no_data" as const };
    if (!judged) return { ...d, verdict: "not_judged" as const };
    const change = round(d.value - bMean, 3);
    return { ...d, change, verdict: d.value < threshold ? ("saved" as const) : ("not_saved" as const) };
  });
  const rep = reporting.filter((d) => d.verdict !== "no_data").map((d) => d.value as number);
  const num = (v: number) => (Number.isFinite(v) ? round(v, 3) : null);
  const saved = reporting.filter((d) => d.verdict === "saved").length;

  let overall: Overall;
  if (base.length < 2) {
    overall = "inconclusive";
    notes.push(`Need at least 2 normal days with good data before the change; have ${base.length}.`);
  } else if (rep.length === 0) {
    overall = "waiting";
    notes.push("No day with enough readings after the change yet.");
  } else if (saved === rep.length && rep.length >= 2) overall = "verified";
  else if (saved === rep.length) {
    overall = "partly";
    notes.push("Only one day after the change so far: one good day is not proof that the habit lasts.");
  } else if (saved > 0) overall = "partly";
  else overall = "not_verified";

  if (bMean > 0 && Number.isFinite(bSd) && bSd / bMean > 0.5)
    notes.push("Normal days vary a lot (weather, who was home), so only a big change can be confirmed.");

  const rMean = rep.length ? mean(rep) : null;
  const measured = rMean === null || !judged ? null : round(bMean - rMean, 3);
  return {
    plan: {
      actionDay: plan.actionDay,
      windowId: plan.windowId,
      metric: plan.metric,
      baselineDays: plan.baselineDays ?? before.length,
      minCoverage,
      predictedSavingPerDay: plan.predictedSavingPerDay ?? null,
      excludeDays: [...skip],
    },
    baseline: {
      days: before,
      n: base.length,
      mean: num(bMean),
      sd: num(bSd),
      min: num(bMin),
      max: num(bMax),
    },
    reporting: { days: reporting, n: rep.length, mean: rMean === null ? null : round(rMean, 3) },
    threshold: judged ? num(threshold) : null,
    thresholdRule,
    overall,
    measuredSavingPerDay: measured,
    measuredSavingPct: measured === null || !(bMean > 0) ? null : round((measured / bMean) * 100, 1),
    notes,
  };
}

function fmt(v: number): string {
  return Number.isFinite(v) ? String(round(v, 2)) : "n/a";
}
