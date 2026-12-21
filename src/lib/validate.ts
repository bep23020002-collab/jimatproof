// Method validation on real readings, clearly separate from any saving claim.
//   Placebo test: pretend a change was made on a day when nothing changed. A sound
//     verifier must NOT report a saving.
//   Detection test: take the real uses after a pretend change day and lower them by a
//     known percentage. How often does the verifier catch it, and how small a change
//     can it see with this much data?

import { type Use, type UseMetric, type UseOverall, inWindow, verifyUses } from "./mvUses";
import { windowById } from "./days";
import { localTime } from "./readings";

export interface PlaceboRun {
  /** The pretend change day (change at 08:00 local). */
  day: string;
  before: number;
  after: number;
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
  placebo: PlaceboRun[];
  falseClaims: number;
  detection: DetectionRow[];
  /** Smallest tested cut caught in at least 80% of runs, or null if none (more data needed). */
  minDetectablePct: number | null;
  note: string;
}

/** Candidate pretend-change days: each meter day with at least `minUses` uses before and after it. */
function pretendDays(uses: Use[], minUses: number): string[] {
  const days = [...new Set(uses.map((u) => u.day))].sort();
  return days.filter((d) => {
    const t = localTime(d, 8);
    return uses.filter((u) => u.end <= t).length >= minUses && uses.filter((u) => u.start >= t).length >= minUses;
  });
}

function lowered(u: Use, metric: UseMetric, factor: number): Use {
  if (metric === "minutes") return { ...u, minutes: u.minutes * factor, kwh: u.kwh * factor };
  if (metric === "kwh") return { ...u, kwh: u.kwh * factor, avgW: u.avgW * factor };
  return { ...u, avgW: u.avgW * factor, kwh: u.kwh * factor };
}

export function validate(allUses: Use[], windowId: string, metric: UseMetric, effects = [10, 15, 20, 30]): Validation {
  const w = windowById(windowId);
  const uses = allUses.filter((u) => inWindow(u, w));
  const days = pretendDays(uses, 3);
  const placebo: PlaceboRun[] = days.map((day) => {
    const actionAt = localTime(day, 8);
    const r = verifyUses(uses, { actionAt, windowId, metric });
    return {
      day,
      before: r.rows.filter((x) => x.side === "before").length,
      after: r.rows.filter((x) => x.side === "after").length,
      verdict: r.overall,
      changePct: r.changePct,
      p: r.test?.p ?? null,
    };
  });
  const falseClaims = placebo.filter((r) => r.verdict === "verified").length;
  const detection: DetectionRow[] = effects.map((effectPct) => {
    let detected = 0;
    for (const day of days) {
      const actionAt = localTime(day, 8);
      const factor = 1 - effectPct / 100;
      const changed = uses.map((u) => (u.start >= actionAt ? lowered(u, metric, factor) : u));
      if (verifyUses(changed, { actionAt, windowId, metric }).overall === "verified") detected++;
    }
    return { effectPct, runs: days.length, detected, rate: days.length ? detected / days.length : 0 };
  });
  const minDetectable = detection.find((d) => d.runs > 0 && d.rate >= 0.8)?.effectPct ?? null;
  const note =
    days.length === 0
      ? "Not enough uses yet: each pretend change day needs at least 3 uses before and after it."
      : `${days.length} pretend change day(s) on real readings. Placebo: the verifier claimed a saving ${falseClaims} time(s) when nothing had changed.` +
        (minDetectable !== null
          ? ` It caught a ${minDetectable}% cut in at least 80% of runs.`
          : " With this little data it cannot yet reliably catch the cuts tested.");
  return { windowLabel: w.label, metric, placebo, falseClaims, detection, minDetectablePct: minDetectable, note };
}
