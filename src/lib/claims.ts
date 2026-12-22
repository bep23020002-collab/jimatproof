// Check common claims about an appliance against its meter readings. Deterministic and
// explainable: each check is a fixed test with a stated rule, so anyone can see why it
// says true, false or "not proven". Pure functions — they run in the browser too.

import { type DayStats, WINDOWS, dayStats } from "./days";
import { type Use, type UseMetric, toUses, verifyUses } from "./mvUses";
import { type Reading, localHour, localTime, mean, round } from "./readings";
import { type Signature, detectRuns, groupSessions, signature, standbyW } from "./sessions";
import { linearFit, rng } from "./stats";
import type { WeatherData } from "./weather";

export type Verdict = "true" | "false" | "likely" | "unlikely" | "not_proven";

export const VERDICT_LABEL: Record<Verdict, string> = {
  true: "True",
  false: "False",
  likely: "Likely true",
  unlikely: "Unlikely",
  not_proven: "Not proven",
};

export interface ClaimResult {
  id: string;
  claim: string;
  verdict: Verdict;
  evidence: string;
  rule: string;
}

export interface Analysis {
  readings: number;
  days: DayStats[];
  signature: Signature;
  uses: Use[];
  /** Average appliance kWh per day in each part of the day, over the days whose readings cover it. */
  pace: { perDay: number; sharePct: Record<string, number>; parts: { id: string; label: string; kwhPerDay: number; days: number }[] };
}

export function analyse(readings: Reading[], weather: WeatherData | null): Analysis {
  const runs = detectRuns(readings);
  const sessions = groupSessions(runs);
  const days = dayStats(readings, runs, standbyW(readings));
  const parts = (["day", "evening", "night"] as const).map((id) => {
    const good = days.filter((d) => d.windows[id].coverage >= 0.8);
    return { id, label: WINDOWS.find((w) => w.id === id)!.label, kwhPerDay: round(mean(good.map((d) => d.windows[id].applianceKwh)) || 0, 2), days: good.length };
  });
  const perDay = round(parts.reduce((a, p) => a + p.kwhPerDay, 0), 2);
  const tot = perDay || 1;
  return {
    readings: readings.length,
    days,
    signature: signature(readings, runs, sessions, localHour),
    uses: toUses(sessions, weather),
    pace: { perDay, parts, sharePct: Object.fromEntries(parts.map((p) => [p.id, round((p.kwhPerDay / tot) * 100, 0)])) },
  };
}

/** "It only runs at night" (23:00–08:00). */
export function claimNightOnly(a: Analysis): ClaimResult {
  const night = a.pace.sharePct.night ?? 0;
  const days = Math.min(...a.pace.parts.map((p) => p.days));
  const verdict: Verdict = days < 1 ? "not_proven" : night >= 90 ? "true" : night <= 60 ? "false" : "unlikely";
  return {
    id: "night-only",
    claim: "It only runs at night.",
    verdict,
    evidence: `${night}% of its energy is used between 23:00 and 08:00 (daytime ${a.pace.sharePct.day ?? 0}%, evening ${a.pace.sharePct.evening ?? 0}%).`,
    rule: "True if at least 90% of the energy is used 23:00–08:00; false if 60% or less.",
  };
}

/** "It is an inverter unit" (power varies instead of only switching on and off). */
export function claimInverter(a: Analysis): ClaimResult {
  const s = a.signature;
  const spread = s.stepW > 0 ? (s.stepP90W - s.stepP10W) / s.stepW : 0;
  const stops = s.medianPauseMin > 0;
  const verdict: Verdict = s.runCount < 5 ? "not_proven" : spread < 0.2 && stops ? "unlikely" : spread >= 0.4 ? "likely" : "not_proven";
  return {
    id: "inverter",
    claim: "It is an inverter air conditioner.",
    verdict,
    evidence: `While running, most runs draw ${s.stepP10W}–${s.stepP90W} W (a ${Math.round(spread * 100)}% spread)${stops ? `, and it switches fully off between runs (typical pause ${s.medianPauseMin} min)` : ""}.`,
    rule: "An inverter varies its power. A narrow band (under 20%) with full stops looks fixed-speed; a wide band (40% or more) looks inverter.",
  };
}

/** One-sided permutation test for a positive slope of y on x. */
export function slopeTest(x: number[], y: number[], iterations = 5_000, seed = 5): { slope: number; r2: number; p: number; n: number } | null {
  const fit = linearFit(x, y);
  if (!fit) return null;
  const rand = rng(seed);
  const ys = y.slice();
  let atLeast = 0;
  for (let i = 0; i < iterations; i++) {
    for (let j = ys.length - 1; j > 0; j--) {
      const k = Math.floor(rand() * (j + 1));
      [ys[j], ys[k]] = [ys[k], ys[j]];
    }
    const f = linearFit(x, ys);
    if (f && f.b >= fit.b) atLeast++;
  }
  return { slope: fit.b, r2: fit.r2, p: (atLeast + 1) / (iterations + 1), n: fit.n };
}

/** "It runs longer on hotter days" (minutes per use vs outdoor temperature). */
export function claimHotter(a: Analysis): ClaimResult {
  const u = a.uses.filter((x) => x.tempC !== null);
  const t = u.length >= 6 ? slopeTest(u.map((x) => x.tempC as number), u.map((x) => x.minutes)) : null;
  const verdict: Verdict = !t ? "not_proven" : t.slope > 0 && t.p < 0.05 ? "likely" : t.slope <= 0 && t.p > 0.5 ? "unlikely" : "not_proven";
  return {
    id: "hotter",
    claim: "Each use runs longer when it is hotter outside.",
    verdict,
    evidence: t
      ? `Over ${t.n} uses, each °C warmer outside goes with ${round(t.slope, 1)} min more per use (R² ${round(t.r2, 2)}; a ${Math.round(t.p * 100)}% chance that luck alone gives a slope this large).`
      : `Needs at least 6 uses with outdoor temperature; has ${u.length}.`,
    rule: "Likely true if the slope is positive and luck alone gives it less than 5% of the time.",
  };
}

/** "A change made at <time> cut its energy use" — the same check as the main page. */
export function claimChange(a: Analysis, actionAt: number, metric: UseMetric = "avgW", windowId = "all"): ClaimResult {
  const r = verifyUses(a.uses, { actionAt, windowId, metric });
  const verdict: Verdict =
    r.overall === "verified" ? "true" : r.overall === "likely" ? "likely" : r.overall === "not_verified" ? (r.changePct !== null && r.changePct >= 0 ? "false" : "not_proven") : "not_proven";
  const when = new Date(actionAt + 8 * 3_600_000).toISOString().slice(0, 16).replace("T", " ");
  return {
    id: "change",
    claim: `The change made at ${when} cut its ${r.plan.metricLabel}.`,
    verdict,
    evidence:
      r.changePct === null
        ? r.notes.join(" ")
        : `${r.rows.filter((x) => x.side === "after").length} uses after vs ${r.rows.filter((x) => x.side === "before").length} before: ${r.changePct > 0 ? "+" : ""}${r.changePct}%${r.weatherAdjusted ? " (adjusted for outdoor temperature)" : ""}${r.test ? `; a ${Math.round(r.test.p * 100)}% chance that luck alone looks like this` : ""}.`,
    rule: "True only if uses after the change are at least 10% lower, luck alone explains it less than 5% of the time, and they come from at least 2 days.",
  };
}

export function checkAll(a: Analysis): ClaimResult[] {
  return [claimNightOnly(a), claimInverter(a), claimHotter(a)];
}

export { localTime };
