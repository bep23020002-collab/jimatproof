// Method validation on real readings, clearly separate from any saving claim.
//   Placebo test ("does the checker cheat?"): pretend a change was made at a time when
//     nothing changed. A sound verifier must NOT report a saving.
//   Detection test: take the real uses after a pretend change and lower them by a known
//     percentage. How often does the verifier catch it with this much data?
//   Simulated full loop: one worked example of what a real change would look like,
//     built from real uses with a known cut injected — labelled as a simulation.
// Pretend change points are tried at 08:00, 13:00 and 18:00 of every day. Runs that share
// days are not independent, so these are a sanity check, not a formal error rate.

import { type Use, type UseMetric, type UseOverall, type UseResult, inWindow, verifyUses } from "./mvUses";
import { windowById } from "./days";
import { addDays, localTime } from "./readings";
import { rng } from "./stats";

export interface PlaceboRun {
  /** Pretend change time, local "YYYY-MM-DD HH:00". */
  at: string;
  before: number;
  after: number;
  afterDays: number;
  verdict: UseOverall;
  changePct: number | null;
  p: number | null;
}

export interface DetectionRow {
  effectPct: number;
  runs: number;
  detected: number;
  rate: number;
}

export interface Validation {
  windowLabel: string;
  metric: UseMetric;
  days: number;
  placebo: PlaceboRun[];
  falseClaims: number;
  detection: DetectionRow[];
  /** Smallest tested cut caught in at least 80% of runs, or null if none (more data needed). */
  minDetectablePct: number | null;
  /** How detection grows with more days of data (resampled from the real days). */
  power: PowerCurve | null;
  /** A worked example: real uses with a known cut injected after a pretend change. */
  simulation: { at: string; cutPct: number; result: UseResult } | null;
  note: string;
}

const HOURS = [8, 13, 18];

function points(uses: Use[], minUses: number): { at: string; t: number; afterDays: number }[] {
  const days = [...new Set(uses.map((u) => u.day))].sort();
  const out: { at: string; t: number; afterDays: number }[] = [];
  for (const d of days)
    for (const h of HOURS) {
      const t = localTime(d, h);
      const before = uses.filter((u) => u.end <= t);
      const after = uses.filter((u) => u.start >= t);
      if (before.length >= minUses && after.length >= minUses)
        out.push({ at: `${d} ${String(h).padStart(2, "0")}:00`, t, afterDays: new Set(after.map((u) => u.day)).size });
    }
  return out;
}

function lowered(u: Use, metric: UseMetric, factor: number): Use {
  if (metric === "minutes") return { ...u, minutes: u.minutes * factor, kwh: u.kwh * factor };
  if (metric === "kwh") return { ...u, kwh: u.kwh * factor, avgW: u.avgW * factor };
  return { ...u, avgW: u.avgW * factor, kwh: u.kwh * factor };
}

export interface PowerCurve {
  cutPct: number;
  reps: number;
  realDays: number;
  /** rate: share of resamples where the injected cut was caught; falseRate: share of no-change resamples called "verified". */
  points: { days: number; rate: number; falseRate: number }[];
  /** Fewest days of data that catch the cut in at least 80% of resamples, or null if none tested. */
  daysNeeded: number | null;
}

/**
 * Power by resampling: build N-day records by drawing real days (with replacement), lower
 * the second half by `cutPct`, and count how often the checker says "verified".
 */
export function powerCurve(uses: Use[], windowId: string, metric: UseMetric, cutPct = 20, dayCounts = [14, 21, 28], reps = 60, seed = 11): PowerCurve | null {
  const byDay = new Map<string, Use[]>();
  for (const u of uses) {
    if (!byDay.has(u.day)) byDay.set(u.day, []);
    byDay.get(u.day)!.push(u);
  }
  const realDays = [...byDay.keys()].sort();
  if (realDays.length < 2) return null;
  const rand = rng(seed);
  const factor = 1 - cutPct / 100;
  const pointsOut = dayCounts.map((n) => {
    let hit = 0;
    let falseHit = 0;
    for (let r = 0; r < reps; r++) {
      const series: Use[] = [];
      for (let i = 0; i < n; i++) {
        const src = realDays[Math.floor(rand() * realDays.length)];
        const day = addDays("2030-01-01", i);
        const shift = localTime(day, 0) - localTime(src, 0);
        for (const u of byDay.get(src)!) series.push({ ...u, id: `${day}-${u.id}`, day, start: u.start + shift, end: u.end + shift });
      }
      const half = Math.floor(n / 2);
      const actionAt = localTime(addDays("2030-01-01", half), 8);
      const changed = series.map((u) => (u.start >= actionAt ? lowered(u, metric, factor) : u));
      if (verifyUses(changed, { actionAt, windowId, metric, iterations: 1_000 }).overall === "verified") hit++;
      // Placebo on the same resampled week: nothing changed, so "verified" would be a false saving.
      if (verifyUses(series, { actionAt, windowId, metric, iterations: 1_000 }).overall === "verified") falseHit++;
    }
    return { days: n, rate: Math.round((hit / reps) * 100) / 100, falseRate: Math.round((falseHit / reps) * 100) / 100 };
  });
  return { cutPct, reps, realDays: realDays.length, points: pointsOut, daysNeeded: pointsOut.find((p) => p.rate >= 0.8)?.days ?? null };
}

export function validate(allUses: Use[], windowId: string, metric: UseMetric, effects = [10, 15, 20, 30], simulateCutPct = 25): Validation {
  const w = windowById(windowId);
  const uses = allUses.filter((u) => inWindow(u, w));
  const days = new Set(uses.map((u) => u.day)).size;
  // Pretend times that split the uses identically are the same test: keep the first of each.
  const seen = new Set<string>();
  const pts = points(uses, 3).filter((p) => {
    const key = uses.filter((u) => u.end <= p.t).length + "/" + uses.filter((u) => u.start >= p.t).length;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const placebo: PlaceboRun[] = pts.map(({ at, t, afterDays }) => {
    const r = verifyUses(uses, { actionAt: t, windowId, metric });
    return {
      at,
      before: r.rows.filter((x) => x.side === "before").length,
      after: r.rows.filter((x) => x.side === "after").length,
      afterDays,
      verdict: r.overall,
      changePct: r.changePct,
      p: r.test?.p ?? null,
    };
  });
  const falseClaims = placebo.filter((r) => r.verdict === "verified").length;
  // Detection only where "verified" is reachable at all (uses after the change on at least 2 days).
  const testable = pts.filter((p) => p.afterDays >= 2);
  const detection: DetectionRow[] = effects.map((effectPct) => {
    let detected = 0;
    const factor = 1 - effectPct / 100;
    for (const { t } of testable) {
      const changed = uses.map((u) => (u.start >= t ? lowered(u, metric, factor) : u));
      if (verifyUses(changed, { actionAt: t, windowId, metric }).overall === "verified") detected++;
    }
    return { effectPct, runs: testable.length, detected, rate: testable.length ? detected / testable.length : 0 };
  });
  const minDetectable = detection.find((d) => d.runs > 0 && d.rate >= 0.8)?.effectPct ?? null;
  // Worked example: the latest testable change point, with the cut injected.
  const ex = testable.at(-1);
  const simulation = ex
    ? {
        at: ex.at,
        cutPct: simulateCutPct,
        result: verifyUses(
          uses.map((u) => (u.start >= ex.t ? lowered(u, metric, 1 - simulateCutPct / 100) : u)),
          { actionAt: ex.t, windowId, metric, predictedPct: simulateCutPct },
        ),
      }
    : null;
  const n = (k: number, word: string) => `${k} ${word}${k === 1 ? "" : "s"}`;
  const note =
    placebo.length === 0
      ? "Not enough uses yet: a pretend change needs at least 3 uses before and after it."
      : `On the ${n(days, "real day")} in order: ${n(placebo.length, "distinct pretend change")}, ${falseClaims === 0 ? "and it never claimed a saving" : `and it claimed a saving ${n(falseClaims, "time")}`}.` +
        (testable.length === 0
          ? " Too few days after them yet to test catching a cut on the real order."
          : testable.length < 3
            ? " Too few pretend changes on the real order to measure detection there; see the rebuilt weeks above."
            : minDetectable !== null
              ? ` On the real order it caught a ${minDetectable}% cut in at least 80% of ${n(testable.length, "run")}.`
              : ` On the real order there are too few days yet to catch the cuts tested.`);
  const power = powerCurve(uses, windowId, metric);
  return { windowLabel: w.label, metric, days, placebo, falseClaims, detection, minDetectablePct: minDetectable, power, simulation, note };
}
