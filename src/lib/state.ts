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
import { type EarlierSummary, loadEarlier } from "./earlier";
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
  planCheck: { cutPct: number; daysClaimed: number; power: PowerCurve | null; weekCutPct: number | null; basisDays: number } | null;
  /** Aggregate results on all of this meter's readings, earlier private days included (no readings). */
  earlier: EarlierSummary | null;
  actionDay: string | null;
  transitionDay: string | null;
  files: { day: string; readings: number; published: boolean }[];
  gemini: { configured: boolean; model: string };
  writable: boolean;
  generatedAt: string;
}

export function getState(): AppState {
  const { readings, files } = loadMeterData();
  const experiment = loadExperiment();
  const weather = loadWeather();
  const earlier = loadEarlier();
  const doneT = experiment.plan?.doneAt ? Date.parse(experiment.plan.doneAt) : undefined;
  const { facts, dayStatsAll, uses } = buildFacts(readings, experiment.household, weather, { beforeT: doneT, spec: experiment.spec });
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
    planCheck: (() => {
      const p = experiment.plan?.output;
      if (!p) return null;
      const e = earlier?.checker;
      const ep = p.windowId === "day" && p.metric === "avgW" ? (p.reductionPct === 10 ? e?.power10 : p.reductionPct === 20 ? e?.power20 : null) : null;
      if (e && ep) {
        const points = ep.points.map((x) => ({ days: x.days, rate: x.catchesPct / 100, falseRate: x.falseSavingPct / 100 }));
        return {
          cutPct: p.reductionPct,
          daysClaimed: p.daysNeeded,
          power: { cutPct: p.reductionPct, reps: 60, realDays: ep.realDays, points, daysNeeded: points.find((x) => x.rate >= 0.8)?.days ?? null },
          weekCutPct: e.weekCutPct,
          basisDays: ep.realDays,
        };
      }
      const base = doneT ? uses.filter((u) => u.end <= doneT) : uses;
      const power = powerCurve(base, p.windowId, p.metric, p.reductionPct, [4, 7, 10]);
      const weekCut = [10, 15, 20, 25, 30, 40].find((c) => {
        const pc = powerCurve(base, p.windowId, p.metric, c, [7]);
        return pc !== null && pc.points[0].rate >= 0.8;
      });
      return { cutPct: p.reductionPct, daysClaimed: p.daysNeeded, power, weekCutPct: weekCut ?? null, basisDays: power?.realDays ?? 0 };
    })(),
    actionDay,
    transitionDay,
    files,
    gemini: { configured: geminiConfigured(), model: geminiModel() },
    writable: canWrite(),
    generatedAt: new Date().toISOString(),
  };
}
