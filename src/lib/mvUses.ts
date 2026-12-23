// Per-use measurement and verification. Each time the air conditioner was used is one
// sample, so a few days give enough samples to test. Weather is taken into account:
// an hour at 33 °C needs more cooling than an hour at 27 °C.

import { type Window, meterDay, windowById } from "./days";
import { mean, quantile, round } from "./readings";
import type { Session } from "./sessions";
import { blockPermutationTest, linearFit, median } from "./stats";
import { type WeatherData, meanTemp, rainBetween } from "./weather";

export type UseMetric = "avgW" | "minutes" | "kwh";

/**
 * Smallest median drop that may be called a saving. A true cut of exactly this size falls on either side of the line
 * about half the time, however long the test runs. 5% was tried on 23 Dec 2026 and dropped: it can prove smaller cuts,
 * but it "found" a saving in 5 of 34 pretend daytime changes on the real record, against 0 of 34 with 10%.
 */
export const MIN_DROP_PCT = 10;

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
  /** Most day shuffles to try in the luck check (default 20,000; every shuffle is tried when there are fewer). */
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
  /** Luck check, shuffling whole days. minP = the smallest p this many days could ever give. */
  test: { observed: number; p: number; iterations: number; daysBefore: number; daysAfter: number; minP: number } | null;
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
    const t = blockPermutationTest(
      before.map((u, i) => ({ value: bVals[i], block: u.day })),
      after.map((u, i) => ({ value: aVals[i], block: u.day })),
      plan.iterations ?? 20_000,
    );
    test = { observed: t.observed, p: t.p, iterations: t.iterations, daysBefore: t.blocksBefore, daysAfter: t.blocksAfter, minP: t.exact ? 1 / t.iterations : 0 };
    if (test.minP >= 0.05)
      notes.push(
        `Too few days to prove anything yet: with ${t.blocksBefore} day${t.blocksBefore === 1 ? "" : "s"} before and ${t.blocksAfter} after, luck alone could look this good at least ${Math.round(test.minP * 100)}% of the time.`,
      );
    changePct = medB ? round(((medA! - medB) / medB) * 100, 1) : null;
    const afterDays = new Set(after.map((u) => u.day)).size;
    if (test.p < 0.05 && changePct !== null && changePct <= -MIN_DROP_PCT && afterDays >= 2) overall = "verified";
    else if (test.p <= 0.2 && changePct !== null && changePct <= -MIN_DROP_PCT) {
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
    test: test ? { ...test, observed: round(test.observed, 3), p: round(test.p, 4), minP: round(test.minP, 4) } : null,
    overall,
    rule: `Verified = uses after the change are at least ${MIN_DROP_PCT}% lower (median), a permutation test that shuffles whole days gives p < 0.05, and they come from at least 2 days. Likely = at least ${MIN_DROP_PCT}% lower with p of 0.2 or less.`,
    notes,
  };
}

/**
 * Could a claimed cut be true? If it were, undoing it (dividing the later uses by 1 − cut) would make them look like
 * normal uses again. The answer is how often luck alone would leave them this far above normal: a small number means
 * the real cut, if there is one, is smaller than claimed. Whole days are shuffled, as in the luck check.
 */
export function claimP(r: UseResult, claimedPct: number, iterations = 20_000): number | null {
  const val = (x: UseRow) => (r.weatherAdjusted ? (x.adjusted as number) : x.value);
  const before = r.rows.filter((x) => x.side === "before").map((x) => ({ value: val(x), block: x.day }));
  const after = r.rows.filter((x) => x.side === "after").map((x) => ({ value: val(x) / (1 - claimedPct / 100), block: x.day }));
  if (before.length < 3 || after.length < 3) return null;
  return round(blockPermutationTest(after, before, iterations).p, 4);
}

/** Average of a list, rounded; NaN-safe helper for the UI. */
export function avg(v: number[]): number | null {
  return v.length ? round(mean(v), 2) : null;
}

/**
 * With nothing changed and a week on each side, the median power per use still moved by -3% to +4.5% on this meter.
 * So a claim of X% is only called false when a cut 5 points smaller than X is ruled out too.
 */
export const CLAIM_MARGIN = 5;

/**
 * A power-per-use test assumes a machine that draws about the same power every time it runs. On six office units from
 * a public dataset (scripts/public-dataset.ts) the rules as they stood called savings nobody had recorded, all of them
 * on the five units whose power swings with the load. So a change is judged only when, on each side of it, the uses
 * drew a steady power: 90th minus 10th percentile under 20% of the median, the "looks fixed-speed" line the inverter
 * check already had. The rule comes from those units and does not remove every false saving on them.
 */
export const STEADY_SPREAD_PCT = 20;

export interface Band {
  fromW: number;
  toW: number;
  spreadPct: number;
}

/** Power drawn while the appliance was actually running in a use (pauses left out). */
export const onPower = (u: Use): number => (u.onMinutes > 0 ? (u.kwh * 60_000) / u.onMinutes : Number.NaN);

/** Where most uses' running power lies. Null with fewer than 3 uses: too few to say. */
export function powerBand(uses: Use[]): Band | null {
  const v = uses.map(onPower).filter((x) => Number.isFinite(x));
  if (v.length < 3) return null;
  const mid = quantile(v, 0.5);
  if (!(mid > 0)) return null;
  const from = quantile(v, 0.1);
  const to = quantile(v, 0.9);
  return { fromW: Math.round(from), toW: Math.round(to), spreadPct: Math.round(((to - from) / mid) * 100) };
}

/** Did the uses draw a steady power on each side of the change? `worst` is the wider side when they did not. */
export function steadyEachSide(uses: Use[], actionAt: number): { steady: boolean; worst: Band | null } {
  const sides = [powerBand(uses.filter((u) => u.end <= actionAt)), powerBand(uses.filter((u) => u.start >= actionAt))].filter((b): b is Band => b !== null);
  const worst = sides.sort((x, y) => y.spreadPct - x.spreadPct)[0] ?? null;
  return worst && worst.spreadPct >= STEADY_SPREAD_PCT ? { steady: false, worst } : { steady: true, worst: null };
}

/** A verdict about a change needs about a week of uses on each side of it. */
export const WEEK_DAYS = 7;

/**
 * Do the uses reach back to the 7th day before the change and forward to the 7th day after it?
 * Warm or quiet days come in groups, so a few days in a row can look like a saving that shuffling days does not
 * catch: with less than a week after the change, this meter gave false savings when nothing was changed
 * (see `everyTime` in audit.ts). Below a week the answer is "too early", whatever the numbers say.
 */
export function weekEachSide(uses: Use[], actionAt: number): boolean {
  const before = uses.filter((u) => u.end <= actionAt).map((u) => u.start);
  const after = uses.filter((u) => u.start >= actionAt).map((u) => u.end);
  const need = (WEEK_DAYS - 1) * 86_400_000;
  return before.length > 0 && after.length > 0 && actionAt - Math.min(...before) >= need && Math.max(...after) - actionAt >= need;
}
