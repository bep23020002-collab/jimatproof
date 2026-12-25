// How often does a comparison "find" a saving when nothing was changed, and does it see a real one?
//
// 1. The way a bill or an app compares (compareTotals): total kWh per day after a date against before it.
//    "Saved" = at least 10% lower. JimatProof looks at the same days, but at the power drawn in each use
//    (weather, whole-day luck check, a week on each side). Most of the gain comes from that choice: people change
//    how long they run things, a better machine changes how much it draws.
//    The result to quote is week against week. With 1 or 3 days a side JimatProof answers "too early" by rule,
//    so its zeros there say nothing about how good it is; they are kept as `tooEarly`, not as a score.
// 2. The same measure on both sides (auditMethods): averages before and after against JimatProof, for power,
//    running time and energy per use, every part of the day, with 7 days, 10 days or everything on each side. It shows what the
//    luck check itself adds, and what it costs in missed savings.
// 3. Every second hour as the pretend change, not only 08:00 (everyTime): this is what showed that less than a
//    week after the change can give a false saving, and why the one-week rule exists.
//
// 4. The same cut made the way a thermostat makes it (pauseTest): the compressor still draws its usual watts but runs
//    less. Extra pauses inside a use are seen; a compressor that stops early and stays off looks like a shorter use.
//
// Every date is tried as a pretend change. Combinations with under a week or fewer than 3 uses on a side cannot be
// judged by JimatProof; they are left out for both and counted in `skipped`. Tests that share days are not independent,
// so these are shares seen on one meter, not a formal error rate. "Real" cuts are put in by code.

import type { Analysis } from "./claims";
import { WINDOWS } from "./days";
import { type Use, type UseMetric, type UseOverall, CLAIM_MARGIN, claimP, steadyEachSide, toUses, verifyUses, weekEachSide } from "./mvUses";
import { localTime, mean } from "./readings";
import { type Run, groupSessions } from "./sessions";
import type { WeatherData } from "./weather";

const METRICS: UseMetric[] = ["avgW", "minutes", "kwh"];
/** Days on each side of the pretend change; null = the whole record. */
const SPANS = [7, 10, null];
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
  /** Comparisons JimatProof refuses to judge: less than a week on a side. */
  tooEarly: number;
  biggestPct: number;
  /** A cut in power put into the later days by code: who sees it? */
  plainSeen: number;
  checkerSeen: number;
  /** With the steady-power rule (added after the public-dataset run): comparisons refused because the power was not steady, and what is left. */
  notSteady: number;
  steadyFalse: number;
  steadySeen: number;
}

export interface Audit {
  /** Total kWh against power in each use, on the same days. */
  totals: { cutPct: number; rows: TotalsRow[]; all: TotalsRow };
  /** Same measure on both sides: every pretend change tried. */
  total: Tally;
  byMetric: Record<UseMetric, Tally>;
  /** Combinations left out because a side had under a week or fewer than 3 uses. */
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
  everyTime: EveryTime;
  /** The first run, before the one-week rule existed, as it was reported then. */
  firstRun: { rulesCommit: string; total: number; jimatproof: number; comparisons: number; ofWhichUnderAWeek: number };
}

/** One round of "real saving or luck?" on /details and /teach. Percentages only: no dates, no readings. */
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

export const pctLess = (before: number[], after: number[]) => (1 - mean(after) / mean(before)) * 100;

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
          if (!weekEachSide(uses, localTime(all[i], 8)) || r.overall === "waiting" || r.overall === "inconclusive") {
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
  const says = (uses: Use[], at: number, metric: UseMetric) =>
    weekEachSide(uses, at) && verifyUses(uses, { actionAt: at, windowId: "all", metric, iterations: 4_000 }).overall === "verified";
  const seenByMetric = { avgW: { comparisons: 0, plain: 0, checker: 0 }, minutes: { comparisons: 0, plain: 0, checker: 0 }, kwh: { comparisons: 0, plain: 0, checker: 0 } };

  // Days with at least 80% of their readings only; a side needs most of its days.
  const rows = [
    { days: 1, need: 1 },
    { days: 3, need: 2 },
    { days: 7, need: 5 },
  ].map(({ days, need }): TotalsRow => {
    const row: TotalsRow = { days, comparisons: 0, plainFalse: 0, checkerFalse: 0, tooEarly: 0, biggestPct: 0, plainSeen: 0, checkerSeen: 0, notSteady: 0, steadyFalse: 0, steadySeen: 0 };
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
      if (!weekEachSide(uses, at)) row.tooEarly++;
      const steady = steadyEachSide(uses, at).steady;
      const falseSaving = says(uses, at, "avgW");
      const cutSeen = says(lowered("avgW"), at, "avgW");
      if (weekEachSide(uses, at) && !steady) row.notSteady++;
      if (falseSaving) row.checkerFalse++;
      if (falseSaving && steady) row.steadyFalse++;
      if (pctLess(before, after.map((x) => x * f)) >= PLAIN_CUT) row.plainSeen++;
      if (cutSeen) row.checkerSeen++;
      if (cutSeen && steady) row.steadySeen++;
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
    tooEarly: sum("tooEarly"),
    biggestPct: Math.max(...rows.map((r) => r.biggestPct)),
    plainSeen: sum("plainSeen"),
    checkerSeen: sum("checkerSeen"),
    notSteady: sum("notSteady"),
    steadyFalse: sum("steadyFalse"),
    steadySeen: sum("steadySeen"),
  };
  return { totals: { cutPct, rows, all: allRows }, total, byMetric, skipped, seenByMetric };
}

/** Every second hour of the record as a pretend change, looked at after each of these numbers of days (null: all of it). */
const LOOKS = [1, 2, 3, 4, 5, 6, 7, 8, 10, 14, null];

export interface EveryTime {
  stepHours: number;
  cutPct: number;
  /** All looks, as if there were no one-week rule. */
  noRule: { tests: number; falseSavings: number };
  /** Looks with a week on each side: what JimatProof really answers. */
  week: { tests: number; falseSavings: number; seen: number; wrongNo: number };
  /** The same looks with the steady-power rule: how many it refuses, and what is left. */
  steady: { refused: number; falseSavings: number; seen: number; wrongNo: number };
}

/**
 * The change can happen at any hour, and people look at the result after any number of days. `seen` and `wrongNo` use
 * the same looks with a cut in power put into the later uses by code: called proven, or wrongly called "False" when
 * someone claims exactly that cut. The looks share most of their days, so this is a sweep, not independent trials.
 */
export function everyTime(uses: Use[], end: number, stepHours = 2, cutPct = 20): EveryTime {
  const hour = 3_600_000;
  const f = 1 - cutPct / 100;
  const out: EveryTime = { stepHours, cutPct, noRule: { tests: 0, falseSavings: 0 }, week: { tests: 0, falseSavings: 0, seen: 0, wrongNo: 0 }, steady: { refused: 0, falseSavings: 0, seen: 0, wrongNo: 0 } };
  const plan = (actionAt: number) => ({ actionAt, windowId: "all", metric: "avgW" as const, iterations: 4_000 });
  for (let t = Math.ceil(uses[0].start / hour) * hour; t < end; t += stepHours * hour)
    for (const look of LOOKS) {
      const until = look === null ? end : t + look * 24 * hour;
      if (until > end) continue;
      const seen = uses.filter((u) => u.end <= until);
      const r = verifyUses(seen, plan(t));
      if (r.changePct === null) continue;
      const wrong = r.overall === "verified";
      out.noRule.tests++;
      if (wrong) out.noRule.falseSavings++;
      if (!weekEachSide(seen, t)) continue;
      const cut = verifyUses(seen.map((u) => (u.start >= t ? { ...u, avgW: u.avgW * f, kwh: u.kwh * f } : u)), plan(t));
      const steady = steadyEachSide(seen, t).steady;
      const wrongNo = (claimP(cut, cutPct - CLAIM_MARGIN, 4_000) ?? 1) < 0.05;
      out.week.tests++;
      if (wrong) out.week.falseSavings++;
      if (cut.overall === "verified") out.week.seen++;
      if (wrongNo) out.week.wrongNo++;
      if (!steady) out.steady.refused++;
      else {
        if (wrong) out.steady.falseSavings++;
        if (cut.overall === "verified") out.steady.seen++;
        if (wrongNo) out.steady.wrongNo++;
      }
    }
  return out;
}

export interface PauseTest {
  cutPct: number;
  /** Week-against-week comparisons, as in the headline result. */
  comparisons: number;
  /** The later uses keep their watts and their length, with extra pauses inside them. */
  seenAsPauses: number;
  /** The compressor stops early at the end of each run and stays off: the use just looks shorter. */
  seenAsEarlyStop: number;
  uses: number;
  /** Uses with a single run. A pause of over 20 minutes starts a new use, so this does NOT mean the thermostat never cut in; see `stays`. */
  usesWithoutPause: number;
  /**
   * With pauses of up to 45 minutes counted as part of one stay: how many stays of an hour or more there were, in how many
   * the compressor never paused, how many pauses there were, and how many of them are too long for "power per use" to include.
   */
  stays: { hourOrMore: number; withoutPause: number; pauses: number; over20Min: number };
}

const piece = (r: Run, start: number, end: number): Run => ({ ...r, start, end, minutes: (end - start) / 60_000, kwh: (r.kwh * (end - start)) / (r.end - r.start) });

/** The same run with a share of it turned into evenly spread pauses of about `pauseMin` minutes. */
export function withPauses(r: Run, share: number, pauseMin: number): Run[] {
  const off = (r.end - r.start) * share;
  const n = Math.max(1, Math.round(off / (pauseMin * 60_000)));
  const on = (r.end - r.start - off) / (n + 1);
  return Array.from({ length: n + 1 }, (_, k) => piece(r, r.start + k * (on + off / n), r.start + k * (on + off / n) + on));
}

/** Multiplying watts by 0.8 is not what a thermostat does, so the 20% cut is also made by running the compressor less. */
export function pauseTest(a: Pick<Analysis, "days" | "uses">, runs: Run[], weather: WeatherData | null, pauseMin: number, cutPct = 20): PauseTest {
  const all = a.days.map((d) => d.day);
  const share = cutPct / 100;
  const sessions = groupSessions(runs);
  const long = groupSessions(runs, { sessionGapMin: 45 }).filter((s) => s.minutes >= 60);
  const gaps = runs.slice(1).map((r, i) => (r.start - runs[i].end) / 60_000).filter((g) => g <= 45);
  const out: PauseTest = {
    cutPct,
    comparisons: 0,
    seenAsPauses: 0,
    seenAsEarlyStop: 0,
    uses: sessions.length,
    usesWithoutPause: sessions.filter((s) => s.runs === 1).length,
    stays: { hourOrMore: long.length, withoutPause: long.filter((s) => s.runs === 1).length, pauses: gaps.length, over20Min: gaps.filter((g) => g > 20).length },
  };
  for (let i = 7; i + 7 <= all.length; i++) {
    const at = localTime(all[i], 8);
    const days = new Set(all.slice(i - 7, i + 7));
    const seen = (change: (r: Run) => Run[]) => {
      const uses = toUses(groupSessions(runs.flatMap((r) => (r.start >= at ? change(r) : [r]))), weather).filter((u) => days.has(u.day));
      return weekEachSide(uses, at) && verifyUses(uses, { actionAt: at, windowId: "all", metric: "avgW", iterations: 4_000 }).overall === "verified";
    };
    out.comparisons++;
    if (seen((r) => withPauses(r, share, pauseMin))) out.seenAsPauses++;
    if (seen((r) => [piece(r, r.start, r.end - (r.end - r.start) * share)])) out.seenAsEarlyStop++;
  }
  return out;
}

/**
 * Rounds for the class game on /details and /teach, picked by a fixed rule rather than by hand: with nothing changed, the comparison that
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
