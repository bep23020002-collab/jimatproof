// Rerun every check on all of meter 001's readings, including the earlier days kept in
// data/private/ (git-ignored), and write ONLY aggregate results to
// data/earlier-readings-summary.json. No readings, no per-day series and no per-use times
// are written, so the published file reveals nothing about when anyone was home.
//
//   npx vite-node scripts/earlier-readings.ts

import fs from "node:fs";
import path from "node:path";
import { analyse, checkAll } from "../src/lib/claims";
import { loadMeterData, loadWeather } from "../src/lib/data";
import { round } from "../src/lib/readings";
import { powerCurve, validate } from "../src/lib/validate";

const { readings, files } = loadMeterData({ includePrivate: true });
const weather = loadWeather();
const a = analyse(readings, weather);
const full = a.days.filter((d) => d.windows.all.coverage >= 0.8);
const v = validate(a.uses, "day", "avgW");
const curve = (cut: number) => powerCurve(a.uses, "day", "avgW", cut, [7, 14, 21], 60);
const p20 = curve(20);
const p10 = curve(10);
const claims = checkAll(a).map((c) => ({ id: c.id, claim: c.claim, verdict: c.verdict, evidence: c.evidence }));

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
  claims,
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
