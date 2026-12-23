// How often does each method "find" a saving when nothing was changed?
//   Plain comparison: the average after a date is at least 10% lower than the average before it.
//     This is what "you used 28% less than last week" does.
//   JimatProof: the same readings through verifyUses (weather, whole-day luck check, at least 2 days).
// Every date in the record is tried as a pretend change, for every part of the day, every measure and
// several lengths of record. Tests that share days are not independent, so these are observed shares, not
// a formal error rate. The definitions were fixed before the results were seen; every combination is counted.

import type { Analysis } from "./claims";
import { WINDOWS } from "./days";
import { type Use, type UseMetric, type UseOverall, verifyUses } from "./mvUses";
import { localTime, mean } from "./readings";

const METRICS: UseMetric[] = ["avgW", "minutes", "kwh"];
/** Days on each side of the pretend change; null = the whole record. */
const SPANS = [3, 5, 7, 10, null];
/** A plain comparison "finds" a saving when the average fell by at least this much (JimatProof needs the same drop). */
export const PLAIN_CUT = 10;

export interface Tally {
  tests: number;
  plain: number;
  checker: number;
}

export interface Audit {
  /** Every pretend change tried. */
  total: Tally;
  byMetric: Record<UseMetric, Tally>;
  /** Whole-day kWh, the way a bill or an app compares: N days against the N days before them. */
  daily: { days: number; comparisons: number; plain: number; checker: number; biggestPct: number }[];
  /** The other way round: a real cut in power put into the later week of each week-against-week comparison. Who sees it? */
  realCut: { cutPct: number; comparisons: number; plain: number; checker: number };
}

/** One round of "real saving or luck?" on the front page. Percentages only: no dates, no readings. */
export interface Round {
  /** Days on each side of the comparison. */
  days: number;
  /** What a plain comparison of daily kWh shows, percent less. */
  plainPct: number;
  /** What really happened: nothing, or a cut in power that code put into the later days. */
  truth: "nothing" | "cut";
  cutPct: number | null;
  /** What JimatProof says about the power it draws in each use. */
  verdict: UseOverall;
  usePct: number | null;
  p: number | null;
}

const pctLess = (before: number[], after: number[]) => (1 - mean(after) / mean(before)) * 100;

export function auditMethods(a: Pick<Analysis, "days" | "uses">): Audit {
  const all = a.days.map((d) => d.day);
  const zero = (): Tally => ({ tests: 0, plain: 0, checker: 0 });
  const total = zero();
  const byMetric = { avgW: zero(), minutes: zero(), kwh: zero() };
  const around = (i: number, n: number | null): Use[] => {
    const days = new Set(n === null ? all : all.slice(i - n, i + n));
    return a.uses.filter((u) => days.has(u.day));
  };
  for (const span of SPANS)
    for (let i = span ?? 1; i + (span ?? 1) <= all.length; i++) {
      const uses = around(i, span);
      for (const w of WINDOWS)
        for (const metric of METRICS) {
          const r = verifyUses(uses, { actionAt: localTime(all[i], 8), windowId: w.id, metric, iterations: 4_000 });
          if (r.overall === "waiting" || r.overall === "inconclusive") continue;
          const side = (s: "before" | "after") => r.rows.filter((x) => x.side === s).map((x) => x.value);
          const plain = pctLess(side("before"), side("after")) >= PLAIN_CUT;
          for (const t of [total, byMetric[metric]]) {
            t.tests++;
            if (plain) t.plain++;
            if (r.overall === "verified") t.checker++;
          }
        }
    }

  // Days with at least 80% of their readings only; a side needs most of its days.
  const kwh = new Map(a.days.filter((d) => d.windows.all.coverage >= 0.8).map((d) => [d.day, d.windows.all.applianceKwh]));
  const daily = [
    { days: 1, need: 1 },
    { days: 3, need: 2 },
    { days: 7, need: 5 },
  ].map(({ days, need }) => {
    const pcts: number[] = [];
    let checker = 0;
    for (let i = days; i + days <= all.length; i++) {
      const pick = (from: number) => all.slice(from, from + days).filter((d) => kwh.has(d)).map((d) => kwh.get(d)!);
      const before = pick(i - days);
      const after = pick(i);
      if (before.length < need || after.length < need) continue;
      pcts.push(pctLess(before, after));
      const uses = around(i, days);
      // One claim per comparison: energy per use is the closest per-use measure to a daily total.
      if (verifyUses(uses, { actionAt: localTime(all[i], 8), windowId: "all", metric: "kwh", iterations: 4_000 }).overall === "verified") checker++;
    }
    return { days, comparisons: pcts.length, plain: pcts.filter((p) => p >= PLAIN_CUT).length, checker, biggestPct: pcts.length ? Math.round(Math.max(...pcts)) : 0 };
  });

  const cutPct = 20;
  const f = 1 - cutPct / 100;
  const realCut = { cutPct, comparisons: 0, plain: 0, checker: 0 };
  for (let i = 7; i + 7 <= all.length; i++) {
    const pick = (from: number) => all.slice(from, from + 7).filter((d) => kwh.has(d)).map((d) => kwh.get(d)!);
    const before = pick(i - 7);
    const after = pick(i).map((x) => x * f);
    if (before.length < 5 || after.length < 5) continue;
    const at = localTime(all[i], 8);
    const uses = around(i, 7).map((u) => (u.start >= at ? { ...u, avgW: u.avgW * f, kwh: u.kwh * f } : u));
    realCut.comparisons++;
    if (pctLess(before, after) >= PLAIN_CUT) realCut.plain++;
    if (verifyUses(uses, { actionAt: at, windowId: "all", metric: "avgW", iterations: 4_000 }).overall === "verified") realCut.checker++;
  }
  return { total, byMetric, daily, realCut };
}

/**
 * Rounds for the front page, picked by a fixed rule rather than by hand: with nothing changed, the comparison that
 * shows the biggest drop for 3 days and for 1 day, and the second biggest for a week (the biggest is the page's
 * headline, which would give the answer away); with a 20% cut in power put in by code, the week-against-week
 * comparisons that show the smallest and the biggest drop.
 */
export function gameRounds(a: Pick<Analysis, "days" | "uses">, cutPct = 20): Round[] {
  const all = a.days.map((d) => d.day);
  const kwh = new Map(a.days.filter((d) => d.windows.all.coverage >= 0.8).map((d) => [d.day, d.windows.all.applianceKwh]));
  const rounds = (days: number, need: number, cut: number | null): Round[] => {
    const f = cut === null ? 1 : 1 - cut / 100;
    const out: Round[] = [];
    for (let i = days; i + days <= all.length; i++) {
      const pick = (from: number) => all.slice(from, from + days).filter((d) => kwh.has(d)).map((d) => kwh.get(d)!);
      const before = pick(i - days);
      const after = pick(i).map((x) => x * f);
      if (before.length < need || after.length < need) continue;
      const at = localTime(all[i], 8);
      const set = new Set(all.slice(i - days, i + days));
      const uses = a.uses.filter((u) => set.has(u.day)).map((u) => (u.start >= at ? { ...u, avgW: u.avgW * f, kwh: u.kwh * f } : u));
      const r = verifyUses(uses, { actionAt: at, windowId: "all", metric: "avgW", iterations: 4_000 });
      out.push({ days, plainPct: Math.round(pctLess(before, after)), truth: cut === null ? "nothing" : "cut", cutPct: cut, verdict: r.overall, usePct: r.changePct, p: r.test?.p ?? null });
    }
    return out.sort((x, y) => y.plainPct - x.plainPct);
  };
  const real = rounds(7, 5, cutPct);
  return [rounds(3, 2, null)[0], real.at(-1), rounds(7, 5, null)[1], real[0], rounds(1, 1, null)[0]].filter((r): r is Round => Boolean(r));
}
