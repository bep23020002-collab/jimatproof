// Aggregate results on all of meter 001's readings, including earlier days that are kept private.
// Written by scripts/earlier-readings.ts; contains no readings and no per-day or per-use data.

import fs from "node:fs";
import path from "node:path";
import type { Verdict } from "./claims";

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
  /** Share of rebuilt weeks that catch a cut of each size, with 7 and 14 days of normal use. */
  provable: { windowId: string; metric: "avgW" | "minutes"; cutPct: number; catches7Pct: number | null; catches14Pct: number | null }[];
  claims: { id: string; claim: string; verdict: Verdict; evidence: string }[];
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

export function loadEarlier(): EarlierSummary | null {
  const file = path.join(process.cwd(), "data", "earlier-readings-summary.json");
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, "utf8")) as EarlierSummary;
}

export interface Proof {
  /** 7 or 14 only if rebuilt weeks caught the cut at least 80% of the time with that many days; 21 = longer than two weeks. */
  daysNeeded: 7 | 14 | 21;
  /** The cut size in the table the answer rests on (null: the cut is smaller than every size in the table). */
  basedOnCutPct: number | null;
  caught7Pct: number | null;
  caught14Pct: number | null;
}

/**
 * How long a test must run to prove a cut, read from the table built on all of the meter's days.
 * A cut that falls between two sizes in the table is judged by the smaller size, because a smaller cut
 * is never easier to catch; so the answer is never more hopeful than the table. A cut smaller than every
 * size in the table needs a test longer than two weeks. Null when the table has no rows for this window and metric.
 */
export function proofFor(provable: EarlierSummary["provable"], windowId: string, metric: string, cutPct: number): Proof | null {
  const rows = provable.filter((r) => r.windowId === windowId && r.metric === metric).sort((a, b) => b.cutPct - a.cutPct);
  if (rows.length === 0) return null;
  const row = rows.find((r) => r.cutPct <= cutPct);
  if (!row) return { daysNeeded: 21, basedOnCutPct: null, caught7Pct: null, caught14Pct: null };
  const c7 = row.catches7Pct ?? 0;
  const c14 = row.catches14Pct ?? 0;
  return { daysNeeded: c7 >= 80 ? 7 : c14 >= 80 ? 14 : 21, basedOnCutPct: row.cutPct, caught7Pct: row.catches7Pct, caught14Pct: row.catches14Pct };
}

/** Fewest days that catch the cut in at least 80% of rebuilt weeks. */
export function daysFor(points: PowerPoint[]): number | null {
  return points.find((p) => p.catchesPct >= 80)?.days ?? null;
}
