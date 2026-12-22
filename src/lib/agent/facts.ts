import type { EarlierSummary } from "../earlier";
// The facts the agent is allowed to see and quote. Built by deterministic code from
// the meter readings, the weather and the tariff. Only these summaries are ever sent
// to Gemini — never the raw readings.

import { type DayStats, WINDOWS, dayStats, windowById } from "../days";
import { USE_METRIC, type Use, type UseMetric, inWindow, toUses } from "../mvUses";
import { type Reading, localHour, mean, round } from "../readings";
import { type Session, type Signature, detectRuns, groupSessions, signature, standbyW } from "../sessions";
import { median } from "../stats";
import { type TariffId, type TariffOptions, bill, savingValue, sebBand, sebKwhToLowerBand } from "../tariff";
import type { WeatherData } from "../weather";
import { type ApplianceSpec, checkSpec } from "../spec";

export interface HouseholdInfo {
  tariff: TariffId;
  /** Flat tariff only: the landlord's price per kWh, in sen. */
  flatSenPerKwh?: number;
  /** kWh per month on the bill the owner pays (whole house, or their room sub-meter), from their latest bill. */
  monthKwh: number;
  monthKwhSource: string;
  /** Free text from the owner: routines and limits the agent must respect. */
  notes: string;
  /** Who pays for the metered appliance's electricity (default: the owner, on the bill above). */
  meterPayer?: "owner" | "landlord";
}

/**
 * What one kWh is worth on a landlord's SEB Tariff D bill when the house's monthly total is not
 * known (and is not published): from 18 sen (lowest band) to 31.5 sen + 8% SST, after the 25%
 * Sarawak discount. A band edge can make a single kWh worth more.
 */
export const LANDLORD_SEB_SEN_RANGE: [number, number] = [13.5, 25.5];

export function tariffOpts(h: HouseholdInfo): TariffOptions {
  return { flatSen: h.flatSenPerKwh };
}

export interface Facts {
  meterName: string;
  place: string;
  signature: Signature;
  /** Every use of the appliance, local time, with the outdoor temperature during it. */
  uses: { start: string; end: string; minutes: number; kwh: number; avgW: number; tempC: number | null; rainMm: number | null }[];
  /** Median per use in each window (normal days so far). */
  useMedians: Record<string, { uses: number; avgW: number | null; minutes: number | null; kwh: number | null }>;
  days: { day: string; windows: Record<string, { applianceKwh: number; onHours: number; coverage: number }> }[];
  /** Average per day over days with good coverage, per window. */
  averages: Record<string, { applianceKwh: number; onHours: number; days: number }>;
  household: HouseholdInfo;
  /**
   * When aggregates over all of this meter's days exist (earlier days kept private), the averages,
   * per-use medians and pace above use them; this says so, and lists which cuts the meter can prove.
   */
  allDays: { days: number; publishedDays: number; first: string; last: string; provable: EarlierSummary["provable"] } | null;
  /** The maker's published spec for the owner's model and how the meter compares (if known). */
  applianceSpec: (Omit<ApplianceSpec, "sourceUrl"> & { measuredVsSpec: string; shareOfMaxPct: number | null }) | null;
  billing: {
    monthBillRm: number;
    averageSenPerKwh: number;
    bandNote: string;
    /** The appliance's share of the monthly bill, estimated from the meter days. */
    applianceMonthKwh: number;
    applianceSharePct: number;
    /** What 1 kWh/day less (30 kWh/month) is worth on this bill. */
    rmPer30KwhSaved: number;
    lowerBand: { kwh: number; toSen: number } | null;
    /** How the monthly pace is built: average kWh/day in each part of the day, over the days that cover it. */
    pace: { perDay: number; parts: { windowId: string; label: string; kwhPerDay: number; days: number }[]; sharePct: Record<string, number> };
    /** For comparison: the same appliance on the owner's flat sub-meter rate (what tenants pay per kWh). */
    onSubMeterRm: number | null;
    /** For a flat sub-meter rate: what SEB Tariff D charges per kWh at the same monthly use (context only). */
    sebSenSameUse: number | null;
    /** When the landlord pays for the metered appliance: its monthly cost on the landlord's SEB bill, as a range. */
    landlord: { senMin: number; senMax: number; applianceMonthRmMin: number; applianceMonthRmMax: number } | null;
  };
}

const fmtLocal = (t: number) => new Date(t + 8 * 3_600_000).toISOString().slice(0, 16).replace("T", " ");

export function buildFacts(
  readings: Reading[],
  household: HouseholdInfo,
  weather: WeatherData | null,
  opts: { meterName?: string; beforeT?: number; spec?: ApplianceSpec; earlier?: EarlierSummary | null } = {},
): { facts: Facts; dayStatsAll: DayStats[]; sessions: Session[]; uses: Use[] } {
  const runs = detectRuns(readings);
  const sessions = groupSessions(runs);
  const uses = toUses(sessions, weather);
  const sig = signature(readings, runs, sessions, localHour);
  const stats = dayStats(readings, runs, standbyW(readings));
  // Normal days only (before any change), so the plan is not based on the change itself.
  const normalStats = opts.beforeT ? stats.filter((d) => Date.parse(`${d.day}T00:00:00Z`) < opts.beforeT!) : stats;
  const normalUses = opts.beforeT ? uses.filter((u) => u.end <= opts.beforeT!) : uses;
  const averages: Facts["averages"] = {};
  const useMedians: Facts["useMedians"] = {};
  for (const w of WINDOWS) {
    const good = normalStats.filter((d) => d.windows[w.id].coverage >= 0.8);
    averages[w.id] = {
      applianceKwh: round(mean(good.map((d) => d.windows[w.id].applianceKwh)) || 0, 2),
      onHours: round(mean(good.map((d) => d.windows[w.id].onHours)) || 0, 2),
      days: good.length,
    };
    const us = normalUses.filter((u) => inWindow(u, w));
    const med = (f: (u: Use) => number, d: number) => (us.length ? round(median(us.map(f)), d) : null);
    useMedians[w.id] = { uses: us.length, avgW: med((u) => u.avgW, 0), minutes: med((u) => u.minutes, 0), kwh: med((u) => u.kwh, 2) };
  }
  // Aggregates over all of this meter's days (earlier private days included) are more reliable than
  // the few published days, so they replace the window averages and per-use medians when present.
  const e = opts.beforeT ? null : (opts.earlier ?? null);
  if (e) {
    for (const w of WINDOWS) {
      if (e.averages[w.id]) averages[w.id] = e.averages[w.id];
      if (e.useMedians[w.id]) useMedians[w.id] = e.useMedians[w.id];
    }
  }
  // Monthly pace: each part of the day is averaged over the days whose readings cover that part
  // (the meter often drops offline at night, so whole days with full coverage are rare).
  const paceParts = (["day", "evening", "night"] as const).map((id) => ({ windowId: id, label: WINDOWS.find((w) => w.id === id)!.label, kwhPerDay: averages[id].applianceKwh, days: averages[id].days }));
  const pacePerDay = round(paceParts.reduce((a, p) => a + p.kwhPerDay, 0), 2);
  const applianceMonthKwh = round(pacePerDay * 30, 1);
  const shareTot = paceParts.reduce((a, p) => a + p.kwhPerDay, 0) || 1;
  const sharePct = Object.fromEntries(paceParts.map((p) => [p.windowId, round((p.kwhPerDay / shareTot) * 100, 0)])) as Record<string, number>;
  const b = bill(household.tariff, household.monthKwh, tariffOpts(household));
  const sv = savingValue(household.tariff, household.monthKwh, 30, tariffOpts(household));
  const facts: Facts = {
    meterName: opts.meterName ?? "GridGuard 001",
    place: weather?.place ?? "Sarawak",
    signature: sig,
    uses: uses.map((u) => ({ start: fmtLocal(u.start), end: fmtLocal(u.end), minutes: u.minutes, kwh: u.kwh, avgW: u.avgW, tempC: u.tempC, rainMm: u.rainMm })),
    useMedians,
    days: stats.map((d) => ({
      day: d.day,
      windows: Object.fromEntries(Object.entries(d.windows).map(([k, v]) => [k, { applianceKwh: v.applianceKwh, onHours: v.onHours, coverage: v.coverage }])),
    })),
    averages,
    household,
    allDays: e ? { days: e.days.total, publishedDays: e.days.published, first: e.days.first, last: e.days.last, provable: e.provable } : null,
    applianceSpec: opts.spec
      ? (() => {
          const c = checkSpec(opts.spec!, sig.stepW);
          const { sourceUrl: _u, ...rest } = opts.spec!;
          return { ...rest, measuredVsSpec: c.summary, shareOfMaxPct: c.shareOfMaxPct };
        })()
      : null,
    billing: {
      monthBillRm: b.totalRm,
      averageSenPerKwh: b.averageSenPerKwh,
      bandNote: b.notes[0] ?? "",
      applianceMonthKwh,
      pace: { perDay: pacePerDay, parts: paceParts, sharePct },
      onSubMeterRm: household.flatSenPerKwh ? round((applianceMonthKwh * household.flatSenPerKwh) / 100, 2) : null,
      applianceSharePct: household.monthKwh > 0 ? round(Math.min(100, (applianceMonthKwh / household.monthKwh) * 100), 0) : 0,
      rmPer30KwhSaved: sv.savedRm,
      lowerBand: household.tariff === "seb-d" ? sebKwhToLowerBand(household.monthKwh) : null,
      sebSenSameUse: household.tariff === "flat" && household.meterPayer !== "landlord" ? sebBand(household.monthKwh).sen : null,
      landlord:
        household.meterPayer === "landlord"
          ? {
              senMin: LANDLORD_SEB_SEN_RANGE[0],
              senMax: LANDLORD_SEB_SEN_RANGE[1],
              applianceMonthRmMin: round((applianceMonthKwh * LANDLORD_SEB_SEN_RANGE[0]) / 100, 2),
              applianceMonthRmMax: round((applianceMonthKwh * LANDLORD_SEB_SEN_RANGE[1]) / 100, 2),
            }
          : null,
    },
  };
  return { facts, dayStatsAll: stats, sessions, uses };
}

export interface SavingEstimate {
  windowLabel: string;
  metricLabel: string;
  unit: string;
  usesSoFar: number;
  baselinePerUse: number | null;
  predictedPerUse: number | null;
  predictedPct: number;
  baselineKwhPerDay: number;
  predictedSavingKwhPerDay: number;
  monthKwh: number;
  /** Saving on the payer's bill per month; null when only a range is known (see monthRmRange). */
  monthRm: number | null;
  /** Set when the landlord pays: the saving on the landlord's SEB bill, as a range (RM per month). */
  monthRmRange: [number, number] | null;
  /** Who would see the saving on their bill. */
  payer: "owner" | "landlord";
  assumption: string;
}

/** Deterministic estimate used by the planner tool: never invented by the LLM. */
export function estimateSaving(facts: Facts, windowId: string, metric: UseMetric, reductionPct: number): SavingEstimate {
  const w = windowById(windowId);
  const pct = round(Math.max(0, Math.min(100, Number(reductionPct) || 0)), 0);
  const m = USE_METRIC[metric];
  const base = facts.useMedians[windowId]?.[metric] ?? null;
  const avg = facts.averages[windowId];
  const predictedSavingKwhPerDay = round((avg.applianceKwh * pct) / 100, 2);
  const monthKwh = round(predictedSavingKwhPerDay * 30, 1);
  const landlord = facts.household.meterPayer === "landlord";
  const v = savingValue(facts.household.tariff, facts.household.monthKwh, monthKwh, tariffOpts(facts.household));
  const range: [number, number] | null = landlord
    ? [round((monthKwh * LANDLORD_SEB_SEN_RANGE[0]) / 100, 2), round((monthKwh * LANDLORD_SEB_SEN_RANGE[1]) / 100, 2)]
    : null;
  return {
    windowLabel: w.label,
    metricLabel: m.label,
    unit: m.unit,
    usesSoFar: facts.useMedians[windowId]?.uses ?? 0,
    baselinePerUse: base,
    predictedPerUse: base === null ? null : round((base * (100 - pct)) / 100, metric === "kwh" ? 2 : 0),
    predictedPct: pct,
    baselineKwhPerDay: avg.applianceKwh,
    predictedSavingKwhPerDay,
    monthKwh,
    monthRm: range ? null : v.savedRm,
    monthRmRange: range,
    payer: landlord ? "landlord" : "owner",
    assumption: `${pct}% less energy in ${w.label.toLowerCase()} than the average normal day (${avg.applianceKwh} kWh over ${avg.days} day(s)), every day for 30 days, valued on the whole bill.`,
  };
}
