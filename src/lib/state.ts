// Everything the page needs, computed on the server from the meter files and the experiment.

import { buildFacts, type Facts } from "./agent/facts";
import { type Use, type UseResult, verifyUses } from "./mvUses";
import { geminiConfigured, geminiModel } from "./agent/gemini";
import { loadMeterData, loadWeather } from "./data";
import { type DayStats, DAY_START_HOUR } from "./days";
import { type Experiment, actionDays, canWrite, loadExperiment } from "./experiment";
import { type MvResult, verify } from "./mv";
import { type Reading, localTime } from "./readings";
import { type Run, detectRuns } from "./sessions";
import { type SpecCheck, checkSpec } from "./spec";
import { type Validation, validate } from "./validate";

export interface DaySeries {
  day: string;
  /** Minutes from 08:00 and average watts, 2-minute buckets (null = no data). */
  points: (number | null)[];
  runs: { from: number; to: number; w: number }[];
  /** Minutes from 08:00 that have already happened (less than 1440 only for today). */
  until: number;
}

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
  actionDay: string | null;
  transitionDay: string | null;
  files: { day: string; readings: number; published: boolean }[];
  gemini: { configured: boolean; model: string };
  writable: boolean;
  generatedAt: string;
}

const BUCKET_MIN = 2;

function series(readings: Reading[], runs: Run[], days: string[]): DaySeries[] {
  return days.map((day) => {
    const start = localTime(day, DAY_START_HOUR);
    const n = (24 * 60) / BUCKET_MIN;
    const sum = new Array<number>(n).fill(0);
    const cnt = new Array<number>(n).fill(0);
    for (const r of readings) {
      if (r.t < start || r.t >= start + 86_400_000) continue;
      const i = Math.floor((r.t - start) / (BUCKET_MIN * 60_000));
      sum[i] += r.w;
      cnt[i] += 1;
    }
    return {
      day,
      until: Math.max(0, Math.min(1440, (Date.now() - start) / 60_000)),
      points: sum.map((s, i) => (cnt[i] ? Math.round(s / cnt[i]) : null)),
      runs: runs
        .filter((r) => r.end > start && r.start < start + 86_400_000)
        .map((r) => ({ from: Math.max(0, (r.start - start) / 60_000), to: Math.min(1440, (r.end - start) / 60_000), w: r.meanW })),
    };
  });
}

export function getState(): AppState {
  const { readings, files } = loadMeterData();
  const experiment = loadExperiment();
  const weather = loadWeather();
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
      predictedSavingPerDay: p.output.estimate.predictedKwhPerDay,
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
    actionDay,
    transitionDay,
    files,
    gemini: { configured: geminiConfigured(), model: geminiModel() },
    writable: canWrite(),
    generatedAt: new Date().toISOString(),
  };
}
