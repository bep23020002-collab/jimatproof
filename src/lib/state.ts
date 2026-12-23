import fs from "node:fs";
import path from "node:path";
// Everything the page needs, computed on the server from the meter files and the experiment.

import { buildFacts, type Facts } from "./agent/facts";
import { type Use, type UseResult, verifyUses } from "./mvUses";
import { geminiConfigured, geminiModel } from "./agent/gemini";
import { loadMeterData, loadWeather } from "./data";
import type { DayStats } from "./days";
import { type Experiment, actionDays, canWrite, loadExperiment } from "./experiment";
import { type MvResult, verify } from "./mv";
import { detectRuns } from "./sessions";
import { type SpecCheck, checkSpec } from "./spec";
import type { HeldOut } from "./audit";
import { type EarlierSummary, type OtherUnits, loadEarlier, loadHeldOut, loadOthers, proofFor } from "./earlier";
import { type PowerCurve, type Validation, powerCurve, validate } from "./validate";

import { type DaySeries, series } from "./series";
export type { DaySeries };

export interface AppState {
  facts: Facts;
  dayStats: DayStats[];
  series: DaySeries[];
  experiment: Experiment;
  mv: MvResult | null;
  /** Per-use verification (the main test). */
  mvUse: UseResult | null;
  uses: Use[];
  weather: { place: string; source: string; hours: number } | null;
  specCheck: SpecCheck | null;
  /** Placebo and detection tests of the verifier on the real uses (method validation, not a saving). */
  validation: Validation;
  /**
   * Code's check on the proposed plan: how often rebuilt weeks catch a cut of the size the plan
   * expects, in the plan's window. Null if there is no plan. For the smallest cut a week can show,
   * cuts of 10–40% are tried.
   */
  planCheck: {
    cutPct: number;
    /** Days the plan says a proof needs; 0 = the plan says the meter cannot prove it within four weeks. */
    daysClaimed: number;
    /** The cut size in the proof table the check rests on (the plan's own cut, or the next smaller size tested). */
    basedOnCutPct: number;
    power: PowerCurve | null;
    weekCutPct: number | null;
    /** Smallest cut in the table that 14 days catch at least 80% of the time (null: none, or no table). */
    twoWeekCutPct: number | null;
    basisDays: number;
  } | null;
  /** Aggregate results on all of this meter's readings, earlier private days included (no readings). */
  earlier: EarlierSummary | null;
  /** The finished rules on readings never used to set them. */
  heldOut: HeldOut | null;
  /** The same audit on air conditioners from a public dataset. */
  others: OtherUnits | null;
  actionDay: string | null;
  transitionDay: string | null;
  files: { day: string; readings: number; published: boolean }[];
  gemini: { configured: boolean; model: string };
  writable: boolean;
  generatedAt: string;
  /** Set in the published build: readings are published as hourly totals only, for the housemates' privacy. */
  hourlyOnly?: boolean;
}

const PUBLIC_STATE = path.join(process.cwd(), "data", "public", "state.json");

/** The published build: precomputed from the private readings, every use time rounded to the hour. */
function publicState(): AppState | null {
  if (!fs.existsSync(PUBLIC_STATE)) return null;
  const s = JSON.parse(fs.readFileSync(PUBLIC_STATE, "utf8")) as AppState;
  return { ...s, writable: false, gemini: { configured: geminiConfigured(), model: geminiModel() } };
}

export function getState(): AppState {
  const { readings, files } = loadMeterData();
  if (files.length === 0) {
    const pub = publicState();
    if (pub) return pub;
  }
  const experiment = loadExperiment();
  const weather = loadWeather();
  const earlier = loadEarlier();
  const doneT = experiment.plan?.doneAt ? Date.parse(experiment.plan.doneAt) : undefined;
  const { facts, dayStatsAll, uses } = buildFacts(readings, experiment.household, weather, { beforeT: doneT, spec: experiment.spec, earlier });
  const runs = detectRuns(readings);
  let mv: MvResult | null = null;
  let mvUse: UseResult | null = null;
  let actionDay: string | null = null;
  let transitionDay: string | null = null;
  const p = experiment.plan;
  if (p?.doneAt) {
    ({ actionDay, transitionDay } = actionDays(p.doneAt, p.output.windowId));
    mv = verify(dayStatsAll, {
      actionDay,
      windowId: p.output.windowId,
      metric: "applianceKwh",
      predictedSavingPerDay: p.output.estimate.predictedSavingKwhPerDay,
      excludeDays: transitionDay ? [transitionDay] : [],
    });
    mvUse = verifyUses(uses, { actionAt: Date.parse(p.doneAt), windowId: p.output.windowId, metric: p.output.metric, predictedPct: p.output.estimate.predictedPct });
  }
  return {
    facts,
    dayStats: dayStatsAll,
    series: series(readings, runs, dayStatsAll.map((d) => d.day)),
    experiment,
    mv,
    mvUse,
    uses,
    weather: weather ? { place: weather.place, source: weather.source, hours: Object.keys(weather.hours).length } : null,
    specCheck: experiment.spec ? checkSpec(experiment.spec, facts.signature.stepW) : null,
    validation: validate(
      doneT ? uses.filter((u) => u.end <= doneT) : uses,
      experiment.plan?.output.windowId ?? "all",
      experiment.plan?.output.metric ?? "avgW",
    ),
    earlier,
    heldOut: loadHeldOut(),
    others: loadOthers(),
    planCheck: (() => {
      const p = experiment.plan?.output;
      if (!p) return null;
      // Prefer the table built from all of this meter's days (earlier private days included).
      // A cut between two sizes in the table is judged by the smaller size (see proofFor).
      const rows = earlier?.provable?.filter((r) => r.windowId === p.windowId && r.metric === p.metric) ?? [];
      const proof = earlier ? proofFor(earlier.provable, p.windowId, p.metric, p.reductionPct) : null;
      if (earlier && proof && proof.basedOnCutPct !== null) {
        const points = proof.caught.map((c) => ({ days: c.days, rate: (c.pct ?? 0) / 100, falseRate: 0 }));
        return {
          cutPct: p.reductionPct,
          daysClaimed: p.daysNeeded,
          basedOnCutPct: proof.basedOnCutPct,
          power: { cutPct: proof.basedOnCutPct, reps: 60, realDays: earlier.days.total, points, daysNeeded: proof.daysNeeded },
          weekCutPct: rows.find((r) => (r.catches7Pct ?? 0) >= 80)?.cutPct ?? null,
          twoWeekCutPct: rows.find((r) => (r.catches14Pct ?? 0) >= 80)?.cutPct ?? null,
          basisDays: earlier.days.total,
        };
      }
      const base = doneT ? uses.filter((u) => u.end <= doneT) : uses;
      const power = powerCurve(base, p.windowId, p.metric, p.reductionPct, [14, 21, 28]);
      const weekCut = [10, 15, 20, 25, 30, 40].find((c) => {
        const pc = powerCurve(base, p.windowId, p.metric, c, [7]);
        return pc !== null && pc.points[0].rate >= 0.8;
      });
      return { cutPct: p.reductionPct, daysClaimed: p.daysNeeded, basedOnCutPct: p.reductionPct, power, weekCutPct: weekCut ?? null, twoWeekCutPct: null, basisDays: power?.realDays ?? 0 };
    })(),
    actionDay,
    transitionDay,
    files,
    gemini: { configured: geminiConfigured(), model: geminiModel() },
    writable: canWrite(),
    generatedAt: new Date().toISOString(),
  };
}
