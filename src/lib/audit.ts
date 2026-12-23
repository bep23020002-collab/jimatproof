// How often does a comparison "find" a saving when nothing was changed, and does it see a real one?
//
// 1. The way a bill or an app compares (compareTotals): total kWh per day after a date against before it.
//    "Saved" = at least 10% lower. JimatProof looks at the same days, but at the power drawn in each use
//    (weather, whole-day luck check, at least 2 days). Most of the gain comes from that choice: people change
//    how long they run things, a better machine changes how much it draws.
// 2. The same measure on both sides (auditMethods): averages before and after against JimatProof, for power,
//    running time and energy per use, every part of the day and five lengths of record. This shows what the
//    luck check itself adds, and what it costs in missed savings.
//
// Every date is tried as a pretend change. Combinations with fewer than 3 uses on a side cannot be judged by
// JimatProof; they are left out for both and counted in `skipped`. Tests that share days are not independent,
// so these are shares seen on one meter, not a formal error rate. "Real" cuts are put in by code.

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

export interface TotalsRow {
  /** Days on each side of the date. */
  days: number;
  comparisons: number;
  /** Nothing changed: total kWh fell by at least 10% / JimatProof called the power in each use lower. */
  plainFalse: number;
  checkerFalse: number;
  biggestPct: number;
  /** A cut in power put into the later days by code: who sees it? */
  plainSeen: number;
  checkerSeen: number;
}

export interface Audit {
  /** Total kWh against power in each use, on the same days. */
  totals: { cutPct: number; rows: TotalsRow[]; all: TotalsRow };
  /** Same measure on both sides: every pretend change tried. */
  total: Tally;
  byMetric: Record<UseMetric, Tally>;
  /** Combinations left out because a side had fewer than 3 uses. */
  skipped: number;
  /** Week against week with a real cut in that measure put in by code: how many are seen. */
  seenByMetric: Record<UseMetric, { comparisons: number; plain: number; checker: number }>;
}

/** The same tests on readings that were never used to set the rules (scripts/held-out.ts). Aggregates only. */
export interface HeldOut {
  first: string;
  last: string;
  days: number;
  uses: number;
  stepW: number;
  /** Commit that fixed the rules, before the held-out readings were run. */
  rulesCommit: string;
  audit: Audit;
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
  let skipped = 0;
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
          if (r.overall === "waiting" || r.overall === "inconclusive") {
            skipped++;
            continue;
          }
          const side = (s: "before" | "after") => r.rows.filter((x) => x.side === s).map((x) => x.value);
          const plain = pctLess(side("before"), side("after")) >= PLAIN_CUT;
          for (const t of [total, byMetric[metric]]) {
            t.tests++;
            if (plain) t.plain++;
            if (r.overall === "verified") t.checker++;
          }
        }
    }

  const kwh = new Map(a.days.filter((d) => d.windows.all.coverage >= 0.8).map((d) => [d.day, d.windows.all.applianceKwh]));
  const cutPct = 20;
  const f = 1 - cutPct / 100;
  const cut = (u: Use, metric: UseMetric): Use =>
    metric === "minutes" ? { ...u, minutes: u.minutes * f, kwh: u.kwh * f } : metric === "kwh" ? { ...u, kwh: u.kwh * f } : { ...u, avgW: u.avgW * f, kwh: u.kwh * f };
  const says = (uses: Use[], at: number, metric: UseMetric) => verifyUses(uses, { actionAt: at, windowId: "all", metric, iterations: 4_000 }).overall === "verified";
  const seenByMetric = { avgW: { comparisons: 0, plain: 0, checker: 0 }, minutes: { comparisons: 0, plain: 0, checker: 0 }, kwh: { comparisons: 0, plain: 0, checker: 0 } };

  // Days with at least 80% of their readings only; a side needs most of its days.
  const rows = [
    { days: 1, need: 1 },
    { days: 3, need: 2 },
    { days: 7, need: 5 },
  ].map(({ days, need }): TotalsRow => {
    const row: TotalsRow = { days, comparisons: 0, plainFalse: 0, checkerFalse: 0, biggestPct: 0, plainSeen: 0, checkerSeen: 0 };
    for (let i = days; i + days <= all.length; i++) {
      const pick = (from: number) => all.slice(from, from + days).filter((d) => kwh.has(d)).map((d) => kwh.get(d)!);
      const before = pick(i - days);
      const after = pick(i);
      if (before.length < need || after.length < need) continue;
      const at = localTime(all[i], 8);
      const uses = around(i, days);
      const lowered = (metric: UseMetric) => uses.map((u) => (u.start >= at ? cut(u, metric) : u));
      const pct = pctLess(before, after);
      row.comparisons++;
      row.biggestPct = Math.max(row.biggestPct, Math.round(pct));
      if (pct >= PLAIN_CUT) row.plainFalse++;
      if (says(uses, at, "avgW")) row.checkerFalse++;
      if (pctLess(before, after.map((x) => x * f)) >= PLAIN_CUT) row.plainSeen++;
      if (says(lowered("avgW"), at, "avgW")) row.checkerSeen++;
      if (days === 7)
        for (const metric of METRICS) {
          const own = lowered(metric);
          const val = (u: Use) => (metric === "avgW" ? u.avgW : metric === "minutes" ? u.minutes : u.kwh);
          const t = seenByMetric[metric];
          t.comparisons++;
          if (pctLess(own.filter((u) => u.end <= at).map(val), own.filter((u) => u.start >= at).map(val)) >= PLAIN_CUT) t.plain++;
          if (says(own, at, metric)) t.checker++;
        }
    }
    return row;
  });
  const sum = (k: Exclude<keyof TotalsRow, "biggestPct" | "days">) => rows.reduce((s, r) => s + r[k], 0);
  const allRows: TotalsRow = {
    days: 0,
    comparisons: sum("comparisons"),
    plainFalse: sum("plainFalse"),
    checkerFalse: sum("checkerFalse"),
    biggestPct: Math.max(...rows.map((r) => r.biggestPct)),
    plainSeen: sum("plainSeen"),
    checkerSeen: sum("checkerSeen"),
  };
  return { totals: { cutPct, rows, all: allRows }, total, byMetric, skipped, seenByMetric };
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
