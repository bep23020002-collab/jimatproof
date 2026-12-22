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

/** Fewest days that catch the cut in at least 80% of rebuilt weeks. */
export function daysFor(points: PowerPoint[]): number | null {
  return points.find((p) => p.catchesPct >= 80)?.days ?? null;
}
