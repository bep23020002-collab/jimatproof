// Aggregate results on all of meter 001's readings, including earlier days that are kept private.
// Written by scripts/earlier-readings.ts; contains no readings and no per-day or per-use data.

import fs from "node:fs";
import path from "node:path";
import type { Audit, EveryTime, PauseTest, HeldOut, Round } from "./audit";
import type { ChangeFacts, ClaimInput, ClaimResult, Verdict } from "./claims";
import { MIN_DROP_PCT, WEEK_DAYS } from "./mvUses";

export interface PowerPoint {
  days: number;
  catchesPct: number;
  falseSavingPct: number;
}

export interface EarlierSummary {
  note: string;
  meter: string;
  days: { total: number; fullDays: number; published: number; first: string; last: string };
  signature: { whileRunningW: number; mostRunsW: [number, number]; standbyW: number; typicalPauseMin: number; sameOnEveryDay: string };
  pace: { kwhPerDay: number; sharePct: Record<string, number>; daysPerPart: Record<string, number> };
  uses: { count: number; daytime: number };
  /** Per-window averages over all days, same rule as the app (window counted on a day only if 80% covered). */
  averages: Record<string, { applianceKwh: number; onHours: number; days: number }>;
  useMedians: Record<string, { uses: number; avgW: number | null; minutes: number | null; kwh: number | null }>;
  /** Share of rebuilt weeks that catch a cut of each size, with 7, 14, 21 and 28 days of normal use. */
  provable: {
    windowId: string;
    metric: "avgW" | "minutes";
    cutPct: number;
    catches7Pct: number | null;
    catches14Pct: number | null;
    catches21Pct?: number | null;
    catches28Pct?: number | null;
  }[];
  claims: { id: string; claim: string; verdict: Verdict; evidence: string }[];
  /** Summary of all of the meter's days, for judging the sample house on them. No uses, no days, no readings. */
  record: { signature: ClaimInput["signature"]; pace: ClaimInput["pace"]; hourly: ClaimInput["hourly"]; hotter: ClaimResult; uses: number; days: number };
  /** "A change at 08:00 that day" judged on all of the meter's days, for each day with a week on both sides. No use counts. */
  changes: ChangeFacts[];
  /** Plain before/after comparison against JimatProof on the same readings, with nothing changed. */
  audit: Audit;
  /** Every second hour as the pretend change: with and without the one-week rule. */
  everyTime: EveryTime;
  /** The 20% cut made as a thermostat makes it: extra pauses, or stopping early. */
  pauses: PauseTest;
  /** The five class rounds on /details and /teach (undated percentages). */
  rounds: Round[];
  checker: {
    window: string;
    pretendChanges: number;
    falseSavings: number;
    detection: { cutPct: number; caught: number; runs: number }[];
    power20: { realDays: number; points: PowerPoint[] } | null;
    power10: { realDays: number; points: PowerPoint[] } | null;
    weekCutPct: number | null;
    simulation: { cutPct: number; verdict: string; changePct: number | null; p: number | null } | null;
  };
}

/** The same audit on units from a public dataset (scripts/public-dataset.ts). Aggregates only. */
export interface OtherUnits {
  source: string;
  file: string;
  period: { first: string; last: string };
  units: {
    unit: string;
    uses: number;
    whileRunningW: number | null;
    mostRunsW: [number | null, number | null];
    runSpreadPct: number | null;
    weekAgainstWeek: { comparisons: number; totalFalse: number; jimatproofFalse: number; totalSeesCut: number; jimatproofSeesCut: number; tooEarly: number; notSteady: number; jimatproofFalseSteady: number; jimatproofSeesCutSteady: number };
    sameMeasurePower: { tests: number; plain: number; checker: number };
    pauses: { comparisons: number; seenAsPauses: number; seenAsEarlyStop: number } | null;
    everySixthHour: { week: { tests: number; falseSavings: number; seen: number }; steady: { refused: number; falseSavings: number; seen: number } } | null;
  }[];
  total: Record<string, number>;
}

export function loadOthers(): OtherUnits | null {
  const file = path.join(process.cwd(), "data", "public-dataset-summary.json");
  return fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, "utf8")) as OtherUnits) : null;
}

/** The finished rules on readings never used to set them (scripts/held-out.ts). */
export function loadHeldOut(): HeldOut | null {
  const file = path.join(process.cwd(), "data", "held-out-summary.json");
  return fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, "utf8")) as HeldOut) : null;
}

export function loadEarlier(): EarlierSummary | null {
  const file = path.join(process.cwd(), "data", "earlier-readings-summary.json");
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, "utf8")) as EarlierSummary;
}

export const PROOF_DAYS = [7, 14, 21, 28] as const;

export interface Proof {
  /** Fewest days of normal use (at least two weeks) whose rebuilt weeks caught the cut at least 80% of the time; null = not within four weeks. */
  daysNeeded: number | null;
  /** The cut size in the table the answer rests on (null: the cut is smaller than every size in the table). */
  basedOnCutPct: number | null;
  /** Share of rebuilt weeks that caught that cut, for each test length in the table. */
  caught: { days: number; pct: number | null }[];
  /** The same in plain words, for the model to quote instead of reading the table. */
  inWords: string;
}

/**
 * How long a test must run to prove a cut, read from the table built on all of the meter's days.
 * A cut that falls between two sizes in the table is judged by the smaller size, because a smaller cut
 * is never easier to catch; so the answer is never more hopeful than the table. A cut smaller than every
 * size in the table cannot be backed at all. Null when the table has no rows for this window and metric.
 */
export function proofFor(provable: EarlierSummary["provable"], windowId: string, metric: string, cutPct: number): Proof | null {
  const rows = provable.filter((r) => r.windowId === windowId && r.metric === metric).sort((a, b) => b.cutPct - a.cutPct);
  if (rows.length === 0) return null;
  const row = rows.find((r) => r.cutPct <= cutPct);
  if (!row) {
    const smallest = rows[rows.length - 1].cutPct;
    return {
      daysNeeded: null,
      basedOnCutPct: null,
      caught: [],
      inWords: `A ${cutPct}% cut is smaller than any cut tested (the smallest is ${smallest}%), so this meter cannot back any test length for it.`,
    };
  }
  // A verdict needs a week on each side, so no test is shorter than two weeks.
  const caught = PROOF_DAYS.map((days) => ({ days, pct: row[`catches${days}Pct` as const] ?? null })).filter(
    (c) => c.days >= 2 * WEEK_DAYS && (c.days === 2 * WEEK_DAYS || c.pct !== null),
  );
  const hit = caught.find((c) => (c.pct ?? 0) >= 80);
  const size = row.cutPct === cutPct ? `A ${cutPct}% cut` : `A ${cutPct}% cut was not tested; the next smaller size tested, ${row.cutPct}%,`;
  const rates = `was caught ${caught.map((c) => `${c.pct ?? 0}%`).join(", ")} of the time with ${caught.map((c) => c.days).join(", ")} days of normal use (80% needed)`;
  const longest = caught[caught.length - 1].days;
  return {
    daysNeeded: hit ? hit.days : null,
    basedOnCutPct: row.cutPct,
    caught,
    inWords: hit
      ? `${size} ${rates}, so ${hit.days} days are needed${hit.days === 2 * WEEK_DAYS ? " (a week before the change and a week after)" : ""}.`
      : `${size} ${rates}, so this meter cannot prove it within ${longest === 28 ? "four weeks" : `${longest} days`}.${row.cutPct <= MIN_DROP_PCT ? ` JimatProof calls nothing under ${MIN_DROP_PCT}% a saving, and a true ${row.cutPct}% cut falls on either side of that line, so waiting longer does not help; a bigger cut does.` : ""}`,
  };
}

/** Fewest days that catch the cut in at least 80% of rebuilt weeks. */
export function daysFor(points: PowerPoint[]): number | null {
  return points.find((p) => p.catchesPct >= 80)?.days ?? null;
}
