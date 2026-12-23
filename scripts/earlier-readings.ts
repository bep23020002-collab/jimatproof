// Rerun every check on all of meter 001's readings, including the earlier days kept in
// data/private/ (git-ignored), and write ONLY aggregate results to
// data/earlier-readings-summary.json. No readings, no per-day series and no per-use times
// are written, so the published file reveals nothing about when anyone was home.
//
//   npx vite-node scripts/earlier-readings.ts

import fs from "node:fs";
import path from "node:path";
import { auditMethods, everyTime, gameRounds, pauseTest } from "../src/lib/audit";
import { analyse, changeFacts, checkAll, claimHotter } from "../src/lib/claims";
import { WINDOWS } from "../src/lib/days";
import { inWindow } from "../src/lib/mvUses";
import { loadMeterData, loadWeather } from "../src/lib/data";
import { localTime, mean, round } from "../src/lib/readings";
import { detectRuns } from "../src/lib/sessions";
import { median } from "../src/lib/stats";
import { powerCurve, validate } from "../src/lib/validate";
import type { EarlierSummary } from "../src/lib/earlier";

// The recent days are private too in the published build (only hourly totals are published).
if (!process.env.JIMAT_TELEMETRY_DIR && fs.existsSync(path.join(__dirname, "..", "data", "private", "recent"))) process.env.JIMAT_TELEMETRY_DIR = path.join(__dirname, "..", "data", "private", "recent");
const { readings, files } = loadMeterData({ includePrivate: true });
const weather = loadWeather();
const a = analyse(readings, weather);
const full = a.days.filter((d) => d.windows.all.coverage >= 0.8);
const v = validate(a.uses, "day", "avgW");
const curve = (cut: number) => powerCurve(a.uses, "day", "avgW", cut, [7, 14, 21], 60);
const p20 = curve(20);
const p10 = curve(10);
const claims = checkAll(a).map((c) => ({ id: c.id, claim: c.claim, verdict: c.verdict, evidence: c.evidence }));

// Per-window averages over all days (each window averaged over the days whose readings cover it),
// the same rule the app uses for the published days.
const averages = Object.fromEntries(
  WINDOWS.map((w) => {
    const good = a.days.filter((d) => d.windows[w.id].coverage >= 0.8);
    return [w.id, { applianceKwh: round(mean(good.map((d) => d.windows[w.id].applianceKwh)) || 0, 2), onHours: round(mean(good.map((d) => d.windows[w.id].onHours)) || 0, 2), days: good.length }];
  }),
);
const useMedians = Object.fromEntries(
  WINDOWS.map((w) => {
    const us = a.uses.filter((u) => inWindow(u, w));
    const med = (f: (u: (typeof us)[number]) => number, d: number) => (us.length ? round(median(us.map(f)), d) : null);
    return [w.id, { uses: us.length, avgW: med((u) => u.avgW, 0), minutes: med((u) => u.minutes, 0), kwh: med((u) => u.kwh, 2) }];
  }),
);
// Which cuts the checker can prove: share of rebuilt weeks that catch the cut, with 7, 14, 21 and 28 days of normal use.
// 60 rebuilt weeks per cell with the default seed, like the checker curves above, so the daytime avgW rows for 10% and 20%
// give exactly the same 7-, 14- and 21-day figures as checker.power10 and checker.power20 (28 days comes after them).
const provable: EarlierSummary["provable"] = [];
const pct = (pc: ReturnType<typeof powerCurve>, i: number) => (pc ? Math.round(pc.points[i].rate * 100) : null);
for (const windowId of ["all", "day", "evening", "night"])
  for (const metric of ["avgW", "minutes"] as const)
    for (const cutPct of [10, 20, 30, 40]) {
      const pc = powerCurve(a.uses, windowId, metric, cutPct, [7, 14, 21, 28], 60);
      provable.push({ windowId, metric, cutPct, catches7Pct: pct(pc, 0), catches14Pct: pct(pc, 1), catches21Pct: pct(pc, 2), catches28Pct: pct(pc, 3) });
    }

const out = {
  note: "Aggregates only. Raw readings before 19 Dec 2026 are kept private, as the owner agreed; only these results are published.",
  meter: "GridGuard 001",
  days: { total: files.length, fullDays: full.length, published: files.filter((f) => f.published).length, first: files[0]?.day, last: files.at(-1)?.day },
  signature: {
    whileRunningW: a.signature.stepW,
    mostRunsW: [a.signature.stepP10W, a.signature.stepP90W],
    standbyW: a.signature.standbyW,
    typicalPauseMin: a.signature.medianPauseMin,
    sameOnEveryDay: "Every day shows the same standby (about 4 W) and the same running band, so these are the same air conditioner.",
  },
  pace: { kwhPerDay: a.pace.perDay, sharePct: a.pace.sharePct, daysPerPart: Object.fromEntries(a.pace.parts.map((p) => [p.id, p.days])) },
  uses: { count: a.uses.length, daytime: a.uses.filter((u) => new Date(u.start + 8 * 3_600_000).getUTCHours() >= 8 && new Date(u.start + 8 * 3_600_000).getUTCHours() < 18).length },
  averages,
  useMedians,
  provable,
  claims,
  record: { signature: a.signature, pace: a.pace, hourly: a.hourly, hotter: claimHotter(a), uses: a.uses.length, days: new Set(a.uses.map((u) => u.day)).size },
  // One time a day (08:00), only where there is a week on both sides, and no use counts: each result covers at least
  // a week of days on either side, so it says nothing about any single day.
  changes: a.days.map((d) => changeFacts(a.uses, localTime(d.day, 8))).filter((f) => f.weekEachSide),
  audit: auditMethods(a),
  everyTime: everyTime(a.uses, readings.at(-1)!.t),
  pauses: pauseTest(a, detectRuns(readings), weather, a.signature.medianPauseMin),
  rounds: gameRounds(a),
  checker: {
    window: v.windowLabel,
    pretendChanges: v.placebo.length,
    falseSavings: v.falseClaims,
    detection: v.detection.map((d) => ({ cutPct: d.effectPct, caught: d.detected, runs: d.runs })),
    power20: p20 && { realDays: p20.realDays, points: p20.points.map((x) => ({ days: x.days, catchesPct: Math.round(x.rate * 100), falseSavingPct: Math.round(x.falseRate * 100) })) },
    power10: p10 && { realDays: p10.realDays, points: p10.points.map((x) => ({ days: x.days, catchesPct: Math.round(x.rate * 100), falseSavingPct: Math.round(x.falseRate * 100) })) },
    /** Smallest cut that 7 days of normal use catch in at least 80% of rebuilt weeks (10–40% tried). */
    weekCutPct: [10, 15, 20, 25, 30, 40].find((c) => (powerCurve(a.uses, "day", "avgW", c, [7], 60)?.points[0].rate ?? 0) >= 0.8) ?? null,
    simulation: v.simulation && { cutPct: v.simulation.cutPct, verdict: v.simulation.result.overall, changePct: v.simulation.result.changePct, p: v.simulation.result.test ? round(v.simulation.result.test.p, 4) : null },
  },
};

const file = path.join(__dirname, "..", "data", "earlier-readings-summary.json");
fs.writeFileSync(file, `${JSON.stringify(out, null, 2)}\n`);
console.log(JSON.stringify(out, null, 2));
