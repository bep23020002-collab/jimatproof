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
import { localTime } from "./readings";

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

export function validate(allUses: Use[], windowId: string, metric: UseMetric, effects = [10, 15, 20, 30], simulateCutPct = 25): Validation {
  const w = windowById(windowId);
  const uses = allUses.filter((u) => inWindow(u, w));
  const days = new Set(uses.map((u) => u.day)).size;
  const pts = points(uses, 3);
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
  const note =
    placebo.length === 0
      ? "Not enough uses yet: a pretend change needs at least 3 uses before and after it."
      : `${placebo.length} pretend changes over ${days} days of real readings: the checker claimed a saving ${falseClaims} time(s) when nothing had changed.` +
        (testable.length === 0
          ? " None has uses on 2 days after it yet, so it cannot be tested for catching a cut."
          : minDetectable !== null
            ? ` It caught a ${minDetectable}% cut in at least 80% of ${testable.length} runs.`
            : ` With ${days} days it does not yet reliably catch the cuts tested (best: ${Math.max(...detection.map((d) => d.detected))} of ${testable.length}); it needs more days.`);
  return { windowLabel: w.label, metric, days, placebo, falseClaims, detection, minDetectablePct: minDetectable, simulation, note };
}
