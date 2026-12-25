// Check common claims about an appliance against its meter readings. Deterministic and
// explainable: each check is a fixed test with a stated rule, so anyone can see why it
// says true, false or "not proven". Pure functions — they run in the browser too.

import { type DayStats, WINDOWS, dayStats, uniqueDays } from "./days";
import { type Band, CLAIM_MARGIN, MIN_DROP_PCT, STEADY_SPREAD_PCT, USE_METRIC, WEEK_DAYS, type Use, type UseMetric, type UseOverall, claimP, steadyEachSide, toUses, verifyUses, weekEachSide } from "./mvUses";
import { type Reading, energy, localHour, localTime, mean, round } from "./readings";
import { type Signature, detectRuns, groupSessions, signature, standbyW } from "./sessions";
import { linearFit, rng } from "./stats";
import type { WeatherData } from "./weather";

export type Verdict = "true" | "false" | "likely" | "unlikely" | "not_proven" | "too_early";

export const VERDICT_LABEL: Record<Verdict, string> = {
  true: "True",
  false: "False",
  likely: "Likely true",
  unlikely: "Unlikely",
  not_proven: "Not proven",
  too_early: "Too early to tell",
};

export interface ClaimResult {
  id: string;
  claim: string;
  verdict: Verdict;
  evidence: string;
  rule: string;
}

/** What the checks need: the browser computes it from the CSV, and the server can rerun the checks on it. */
export type ClaimInput = Pick<Analysis, "signature" | "pace" | "uses" | "hourly">;

export interface Analysis {
  readings: number;
  days: DayStats[];
  signature: Signature;
  uses: Use[];
  /** Average appliance kWh per day in each part of the day, over the days whose readings cover it. */
  pace: { perDay: number; sharePct: Record<string, number>; parts: { id: string; label: string; kwhPerDay: number; days: number }[] };
  /** For each local hour 0–23: average appliance kWh in that hour over the days whose readings cover it, and how many days that is. */
  hourly: { kwh: number[]; days: number[] };
}

/** Same rule as the pace: an hour counts on a day only if at least 80% of it has readings. */
function hourlyProfile(readings: Reading[], standby: number): Analysis["hourly"] {
  const sums = new Array(24).fill(0);
  const days = new Array(24).fill(0);
  for (const d of uniqueDays(readings)) {
    for (let k = 0; k < 24; k++) {
      const h = (8 + k) % 24;
      const from = localTime(d, 8 + k);
      const e = energy(readings, from, from + 3_600_000, { aboveW: standby });
      if (e.coverage >= 0.8) {
        sums[h] += e.kwh;
        days[h]++;
      }
    }
  }
  return { kwh: sums.map((v, h) => (days[h] ? round(v / days[h], 4) : 0)), days };
}

export function analyse(readings: Reading[], weather: WeatherData | null): Analysis {
  const runs = detectRuns(readings);
  const sessions = groupSessions(runs);
  const standby = standbyW(readings);
  const days = dayStats(readings, runs, standby);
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
    hourly: hourlyProfile(readings, standby),
  };
}

/** Says which readings a share comes from, so a figure from a few days is never read as the long-run one. */
function inDays(a: ClaimInput): string {
  const n = Math.max(0, ...a.hourly.days);
  return n > 0 ? `In these ${n} day${n === 1 ? "" : "s"} of readings, ` : "";
}

/** "It only runs at night" (23:00–08:00). */
export function claimNightOnly(a: ClaimInput): ClaimResult {
  const night = a.pace.sharePct.night ?? 0;
  const days = Math.min(...a.pace.parts.map((p) => p.days));
  const verdict: Verdict = days < 1 ? "not_proven" : night >= 90 ? "true" : night <= 60 ? "false" : "unlikely";
  return {
    id: "night-only",
    claim: "It only runs at night.",
    verdict,
    evidence: `${inDays(a)}${night}% of its energy is used between 23:00 and 08:00 (daytime ${a.pace.sharePct.day ?? 0}%, evening ${a.pace.sharePct.evening ?? 0}%).`,
    rule: "True if at least 90% of the energy is used 23:00–08:00; false if 60% or less.",
  };
}

/** "It is an inverter unit" (power varies instead of only switching on and off). */
export function claimInverter(a: ClaimInput): ClaimResult {
  const s = a.signature;
  const spread = s.stepW > 0 ? (s.stepP90W - s.stepP10W) / s.stepW : 0;
  const stops = s.medianPauseMin > 0;
  const verdict: Verdict = s.runCount < 5 ? "not_proven" : spread < 0.2 && stops ? "unlikely" : spread >= 0.4 ? "likely" : "not_proven";
  return {
    id: "inverter",
    claim: "It is an inverter air conditioner.",
    verdict,
    evidence: `While running, most runs draw ${s.stepP10W}–${s.stepP90W} W (a ${Math.round(spread * 100)}% spread)${stops ? `, and it switches fully off between runs (typical pause within a use ${s.medianPauseMin} min)` : ""}.`,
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

/** How often luck alone would do this, in words. */
const often = (p: number) => (p < 0.01 ? "less than 1% of the time" : `${Math.round(p * 100)}% of the time`);

/** "It runs longer on hotter days" (minutes per use vs outdoor temperature). */
export function claimHotter(a: ClaimInput): ClaimResult {
  const u = a.uses.filter((x) => x.tempC !== null);
  const t = u.length >= 6 ? slopeTest(u.map((x) => x.tempC as number), u.map((x) => x.minutes)) : null;
  const verdict: Verdict = !t ? "not_proven" : t.slope > 0 && t.p < 0.05 ? "likely" : t.slope <= 0 && t.p > 0.5 ? "unlikely" : "not_proven";
  return {
    id: "hotter",
    claim: "Each use runs longer when it is hotter outside.",
    verdict,
    evidence: t
      ? `Over ${t.n} uses, each °C warmer outside goes with ${round(t.slope, 1)} min more per use. Luck alone would show that much ${often(t.p)}.`
      : `Needs at least 6 uses with outdoor temperature; has ${u.length}.`,
    rule: "Likely true if the slope is positive and luck alone gives it less than 5% of the time.",
  };
}

/** Claimed cuts a change is tested against, percent. */
export const CLAIM_SIZES = [5, 10, 15, 20, 25, 30, 35, 40, 45, 50];

/** Everything needed to judge a claim about a change, with no uses, use counts or readings in it. */
export interface ChangeFacts {
  /** Local "YYYY-MM-DD HH:MM". */
  at: string;
  /** Days of record on each side of the change (calendar arithmetic, not days with uses). */
  daysBefore: number;
  daysAfter: number;
  /** The uses reach a week back and a week forward; without that there is no verdict. */
  weekEachSide: boolean;
  /** Set when the uses did not draw a steady power on one side of the change: that side's band. No verdict then. */
  unsteady?: Band | null;
  overall: UseOverall;
  changePct: number | null;
  /** Luck check for "it went down". */
  p: number | null;
  weatherAdjusted: boolean;
  /** For each size in CLAIM_SIZES: how often luck alone would hide a cut that big. Small = the claim does not hold. */
  claimP: (number | null)[];
  notes: string[];
}

const DAY = 86_400_000;
const localText = (t: number) => new Date(t + 8 * 3_600_000).toISOString().slice(0, 16).replace("T", " ");

/** "on 10 Dec 2026", with the hour only when it is not the 08:00 at which a day begins here. */
export function whenText(at: string): string {
  const [day, hour] = at.split(" ");
  const d = new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  return hour === "08:00" ? `on ${d}` : `on ${d} at ${hour}`;
}

export function changeFacts(uses: Use[], actionAt: number, metric: UseMetric = "avgW", windowId = "all"): ChangeFacts {
  const r = verifyUses(uses, { actionAt, windowId, metric });
  const before = uses.filter((u) => u.end <= actionAt);
  const after = uses.filter((u) => u.start >= actionAt);
  return {
    at: localText(actionAt),
    daysBefore: before.length ? Math.ceil((actionAt - Math.min(...before.map((u) => u.start))) / DAY) : 0,
    daysAfter: after.length ? Math.ceil((Math.max(...after.map((u) => u.end)) - actionAt) / DAY) : 0,
    weekEachSide: weekEachSide(uses, actionAt),
    unsteady: steadyEachSide(uses, actionAt).worst,
    overall: r.overall,
    changePct: r.changePct,
    p: r.test?.p ?? null,
    weatherAdjusted: r.weatherAdjusted,
    claimP: CLAIM_SIZES.map((c) => (r.changePct === null ? null : claimP(r, c, 4_000))),
    notes: r.changePct === null ? r.notes : [],
  };
}

/** What the power did, in one plain sentence. */
function powerMoved(f: ChangeFacts, capital = true): string {
  const c = f.changePct ?? 0;
  const moved = c === 0 ? "the same power as before" : `${Math.abs(c)}% ${c < 0 ? "less" : "more"} power than before`;
  return `${capital ? "While" : "while"} running, it drew ${moved} (${f.daysAfter} days after, ${f.daysBefore} days before${f.weatherAdjusted ? ", outdoor temperature counted" : ""}).`;
}

/** The smallest tested cut that the readings rule out. Smaller ones may still be there: "not 30%" is not "nothing". */
function ruledOut(f: ChangeFacts): string {
  const i = f.claimP.findIndex((p) => p !== null && p < 0.05);
  return i < 0 ? "" : `These readings rule out a cut of ${CLAIM_SIZES[i] + CLAIM_MARGIN}% or more; a smaller one could still be hidden.`;
}


/**
 * Verdict on "a change at <time> cut its power", and, when the claim names a size, on that size.
 * A claim of 32% is tested as 30%: if even the smaller cut does not hold, the larger one cannot.
 */
export function judgeChange(f: ChangeFacts, metric: UseMetric = "avgW", claimedPct: number | null = null): ClaimResult {
  const label = USE_METRIC[metric].label;
  const claim = claimedPct === null ? `The change made ${whenText(f.at)} cut its ${label}.` : `The change made ${whenText(f.at)} cut its ${label} by ${claimedPct}%.`;
  const rule = `Only for appliances that draw a steady power (most uses within ${STEADY_SPREAD_PCT}% of each other, on each side of the change). Needs about a week of uses on each side. True only if uses after the change are at least ${MIN_DROP_PCT}% lower and luck alone (whole days shuffled) explains it less than 5% of the time.${
    claimedPct === null ? "" : ` False if the readings rule out even a cut ${CLAIM_MARGIN} points smaller than claimed: luck would hide one less than 5% of the time.`
  }${metric === "avgW" ? " It tests the power drawn in each use, thermostat pauses included, because the total also moves with how long people run it." : ""}`;
  if (!f.weekEachSide)
    return {
      id: "change",
      claim,
      verdict: "too_early",
      evidence: f.daysBefore === 0 || f.daysAfter === 0 ? `There are no readings ${f.daysBefore === 0 ? "before" : "after"} that date, so there is nothing to compare.` : `The readings cover ${f.daysBefore} day${f.daysBefore === 1 ? "" : "s"} before the change and ${f.daysAfter} after it. It needs ${WEEK_DAYS} days on each side, because a few cool or quiet days look just like a saving.`,
      rule,
    };
  if (f.unsteady)
    return {
      id: "change",
      claim,
      verdict: "not_proven",
      evidence: `This appliance did not draw a steady power: most uses ran at ${f.unsteady.fromW.toLocaleString("en")} to ${f.unsteady.toW.toLocaleString("en")} W, a ${f.unsteady.spreadPct}% spread. On units like that, this test has called savings that nobody had made, so JimatProof does not judge it.`,
      rule,
    };
  const size = claimedPct === null ? null : ([...CLAIM_SIZES].reverse().find((c) => c <= claimedPct - CLAIM_MARGIN) ?? null);
  const pSize = size === null ? null : f.claimP[CLAIM_SIZES.indexOf(size)];
  const refuted = pSize !== null && pSize < 0.05;
  const proven = f.overall === "verified";
  const verdict: Verdict = refuted ? "false" : proven ? "true" : f.overall === "likely" ? "likely" : "not_proven";
  const seen =
    f.changePct === null
      ? f.notes.join(" ")
      : `${powerMoved(f)}${
          // Beside "a cut that big is ruled out" this figure only confuses: it is about a different question.
          f.changePct < 0 && f.p !== null && !refuted ? ` A drop like that happens by itself ${often(f.p)}.` : ""
        }`;
  const sizeText =
    size === null || pSize === null
      ? ""
      : refuted
        ? ` ${ruledOut(f)}`
        : ` A ${claimedPct}% cut cannot be ruled out with this much data.`;
  return {
    id: "change",
    claim,
    verdict,
    evidence: seen + sizeText,
    rule,
  };
}

/** What a claim about a change is really about. Only the power drawn in each use can be judged yet. */
export type ChangeAbout = "power" | "running_time" | "bill_or_total" | "thermostat_setting";

const POWER_WORDS = /\b(power|watts?|wattage|draws?|drawing)\b/i;
const TIME_WORDS = /\b(timers?|schedules?|scheduled|(switch|turn)(es|ed|ing)?( \w+)? off|shorter|fewer hours|less time|hours? (a|per) day|(runs?|ran|running|on for) (for )?(less|fewer))\b/i;
/** On a fixed-speed unit a warmer setting changes how long the compressor runs, not how hard: the blind spot in audit.ts (pauseTest). */
const SETTING_WORDS = /\b(thermostat|set ?point|temperature|(eco|sleep) mode|set(ting)? (it |the \w+ )?(to|at) \d{2}|\d{2} ?(°|degrees?\b|deg\b|c\b)|degrees? (warmer|cooler|higher|lower))|°c/i;
const TOTAL_WORDS = /\b(sav(e|es|ed|ing|ings)|bills?|ringgit|costs?|money|kwh|electricity|energy|usage|total|units|uses? less|used less)\b|\bRM ?\d/i;

/** Something is said to get lower: electricity, a bill, power. */
const LOWER_WORDS = /\b(less|sav(e|es|ed|er|ing|ings)|cuts?|cutting|slash(es|ed)?|lower(s|ed|ing)?|cheaper|half|halve[sd]?|halving|third|quarter|reduc(e|es|ed|ing|tion)|drop(s|ped)?|fell|fallen|(went|gone|goes|going|came|comes) down|more efficient)\b|\d ?% off\b/i;
export function saysLower(question: string): boolean {
  return LOWER_WORDS.test(question);
}

/** A plug-in "saver" by name. */
const SAVER_WORDS = /\b(savers?|(power|energy|electricity|electric|bill)[- ]?saving (device|plug|box|gadget|card|unit|sticker|chip)s?|power factor (correct\w+|device|box)|voltage (stabili[sz]er|optimi[sz]er)|stabili[sz]ers?|gadgets?|eco ?plugs?|penjimat|alat jimat|kotak jimat)\b/i;
/** Words that also have other meanings ("the device mostly runs at night", a smart plug that measures): a saver only when something is said to get lower. */
const PLUG_WORDS = /(?<!\bsmart )\b(plugs?|devices?|boxe?s?|stickers?)\b(?! (shows?|measures?|reads?|records?|logs?)\b)/i;
/** Somebody is selling something. */
const SELLER_WORDS = /\b(sellers?|salesm[ae]n|sales(person|people|lady|guy)|shops?|ads?|adverts?|advertis\w+|promot\w+|tiktok|shopee|lazada|online)\b/i;
/** What a seller may also sell or do, and what is not plugged in between: those claims are about a change to the machine. */
const REAL_CHANGE_WORDS = /\b(air ?con\w*|air[- ]?conditioners?|a\/?c|unit|inverter|compressor|filters?|gas|refill|cleaning|clean(ed)?|servic\w+|repair\w*|timers?|thermostats?|curtains?|insulation|fridge|refrigerator|fans?|lights?|bulbs?|led)\b/i;

/**
 * Is the claim about a plug-in "saver"? Such a device can only save by making the machine draw less power, so with a date
 * the claim is testable even when it is put as "saves 30% electricity".
 */
export function isGadget(question: string | null): boolean {
  if (!question) return false;
  if (SAVER_WORDS.test(question)) return true;
  if (PLUG_WORDS.test(question) && /\b(works?|working|nothing|scam|fake|useless|legit)\b/i.test(question)) return true;
  if (!LOWER_WORDS.test(question)) return false;
  return PLUG_WORDS.test(question) || (SELLER_WORDS.test(question) && !REAL_CHANGE_WORDS.test(question));
}

/**
 * A timer cuts hours and a bill moves with how long people run things, so testing either as power gives a confident
 * wrong answer: an AI reviewer typed "a timer cut the bill by 40%" and got "False" from a power test.
 * The words of the claim decide, not Gemini. Null: the words do not say.
 */
export function changeAbout(question: string | null): ChangeAbout | null {
  if (!question) return null;
  if (TIME_WORDS.test(question)) return "running_time";
  if (SETTING_WORDS.test(question)) return "thermostat_setting";
  if (isGadget(question) || POWER_WORDS.test(question)) return "power";
  return TOTAL_WORDS.test(question) ? "bill_or_total" : null;
}

/** The answer to a claim about hours or the bill: never true or false, and what the meter can say instead. */
export function judgeNotPower(f: ChangeFacts, about: Exclude<ChangeAbout, "power">, claimedPct: number | null = null, timeSeen?: { checker: number; comparisons: number }): ClaimResult {
  const by = claimedPct === null ? "" : ` by ${claimedPct}%`;
  const claim = about === "thermostat_setting" ? `The new temperature setting ${whenText(f.at)} saved${claimedPct === null ? " electricity" : ` ${claimedPct}%`}.` : about === "running_time" ? `The change made ${whenText(f.at)} made it run less${by}.` : `The change made ${whenText(f.at)} cut the bill or the total electricity${by}.`;
  const rule = "JimatProof can only judge the power drawn in each use. Running time and totals move with people's habits, so a claim about them is never called true or false. The same goes for a new temperature setting, which changes how long the machine runs.";
  if (!f.weekEachSide) return { id: "change-other", claim, verdict: "too_early", evidence: judgeChange(f).evidence, rule };
  const power =
    f.changePct === null
      ? ""
      : ` What it can say: ${powerMoved(f, false)}${ruledOut(f) ? ` ${ruledOut(f)} So a bigger saving could only come from running it less.` : ""}`;
  const why =
    about === "running_time"
      ? `This is about how long it runs, and people change that from week to week anyway.${timeSeen ? ` When code cut the running time by 20%, this meter noticed in only ${timeSeen.checker} of ${timeSeen.comparisons} tests.` : ""} So it cannot say yes or no.`
      : about === "thermostat_setting"
        ? "A warmer setting does not make the machine draw less while it runs. It makes it stop sooner and for longer, and this test can miss that. So it cannot say yes or no."
        : "";
  // The question most people ask. Two answers, because the meter knows one and not the other.
  if (about === "bill_or_total")
    return {
      id: "change-other",
      claim,
      verdict: "not_proven",
      evidence: `The machine: ${powerMoved(f, false)} ${ruledOut(f)} The bill: this meter cannot say, because a bill also depends on how long people run it.${ruledOut(f) ? " A bigger saving could only come from running it less." : ""}`.replace(/ {2,}/g, " "),
      rule,
    };
  return { id: "change-other", claim, verdict: "not_proven", evidence: why + power, rule };
}

/** "It did not cut the power": the tests check that something fell, so True or False would answer the opposite claim. */
export function deniesChange(question: string): boolean {
  return /\b(did ?n[o']?t|does ?n[o']?t|do ?n[o']?t|has ?n[o']?t|not|never|no)\b[^.]{0,60}\b(cut|reduc\w*|sav\w*|lower\w*|drop\w*|fall|fell|chang\w*|help\w*|work\w*|less|difference)\b/i.test(question);
}

/** The judgement for the hour closest to `actionAt` in a ready-made table (the sample house: all 29 days), or null. */
export function fromTable(table: ChangeFacts[] | undefined, actionAt: number, record: { first: string; last: string }): ChangeFacts | null {
  if (!table) return null;
  const day = localText(actionAt).slice(0, 10);
  const ready = table.find((f) => f.at.startsWith(day));
  if (ready) return ready;
  // No entry: less than a week on one side, or outside the record. The day counts are calendar arithmetic.
  const count = (from: string, to: string) => Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / DAY));
  const total = count(record.first, record.last) + 1;
  const before = Math.min(total, count(record.first, day));
  return { at: localText(actionAt), daysBefore: before, daysAfter: day < record.first ? total : total - before, weekEachSide: false, overall: "inconclusive", changePct: null, p: null, weatherAdjusted: false, claimP: CLAIM_SIZES.map(() => null), notes: [] };
}

/** The sample house has one published result a day (08:00). Say so when another hour was asked for. */
export function noteHour(r: ClaimResult, ready: ChangeFacts | null, actionAt: number): ClaimResult {
  const asked = localText(actionAt).slice(11);
  return ready && !ready.at.endsWith(asked) ? { ...r, evidence: `${r.evidence} (The sample house has one result a day, for a change at ${ready.at.slice(11)}.)` } : r;
}

/** "A change made at <time> cut its energy use" — the same check as the main page. */
export function claimChange(a: ClaimInput, actionAt: number, metric: UseMetric = "avgW", windowId = "all", claimedPct: number | null = null): ClaimResult {
  return judgeChange(changeFacts(a.uses, actionAt, metric, windowId), metric, claimedPct);
}

export type ShareKind = "only" | "mostly" | "never" | "some";

const pad = (h: number) => `${String(h).padStart(2, "0")}:00`;

/**
 * Share of the appliance's energy between two local hours (the window may wrap past midnight),
 * on the same basis as the pace: each hour averaged over the days whose readings cover it. The three
 * standard parts of the day use the pace's own shares, so the page never shows two numbers for one thing.
 */
export function timeShare(a: ClaimInput, fromHour: number, toHour: number): { sharePct: number; inKwhPerDay: number; kwhPerDay: number; uncoveredHours: number } {
  const inWin = (h: number) => (fromHour <= toHour ? h >= fromHour && h < toHour : h >= fromHour || h < toHour);
  const std = WINDOWS.find((w) => w.id !== "all" && w.fromHour % 24 === fromHour && w.toHour % 24 === toHour);
  const uncoveredHours = a.hourly.days.filter((d) => d === 0).length;
  if (std) return { sharePct: a.pace.sharePct[std.id] ?? 0, inKwhPerDay: a.pace.parts.find((p) => p.id === std.id)?.kwhPerDay ?? 0, kwhPerDay: a.pace.perDay, uncoveredHours };
  const total = a.hourly.kwh.reduce((x, y) => x + y, 0);
  const inside = a.hourly.kwh.reduce((x, y, h) => x + (inWin(h) ? y : 0), 0);
  const share = total > 0 ? inside / total : 0;
  return { sharePct: round(share * 100, 0), inKwhPerDay: round(share * a.pace.perDay, 2), kwhPerDay: a.pace.perDay, uncoveredHours };
}

const SHARE_RULE: Record<ShareKind, { claim: string; rule: string; verdict: (pct: number) => Verdict }> = {
  only: { claim: "It only runs", rule: "True if at least 90% of the energy falls in the window; false if 60% or less.", verdict: (p) => (p >= 90 ? "true" : p <= 60 ? "false" : "unlikely") },
  mostly: { claim: "It mostly runs", rule: "True if more than 55% of the energy falls in the window; false if under 45%.", verdict: (p) => (p > 55 ? "true" : p < 45 ? "false" : "not_proven") },
  never: { claim: "It never runs", rule: "True if at most 2% of the energy falls in the window; false if more than 10%.", verdict: (p) => (p <= 2 ? "true" : p > 10 ? "false" : "unlikely") },
  some: { claim: "It does run", rule: "True if at least 10% of the energy falls in the window; false if under 2%.", verdict: (p) => (p >= 10 ? "true" : p < 2 ? "false" : "not_proven") },
};

/** "It only / mostly / never / sometimes runs between <from> and <to>." */
export function claimTimeShare(a: ClaimInput, fromHour: number, toHour: number, kind: ShareKind): ClaimResult {
  const r = SHARE_RULE[kind];
  const s = timeShare(a, fromHour, toHour);
  const days = new Set(a.uses.map((u) => u.day)).size;
  return {
    id: `share-${kind}-${fromHour}-${toHour}`,
    claim: `${r.claim} between ${pad(fromHour)} and ${pad(toHour)}.`,
    verdict: days < 2 || s.kwhPerDay === 0 || s.uncoveredHours > 0 ? "not_proven" : r.verdict(s.sharePct),
    evidence: `${inDays(a)}${s.sharePct}% of its energy falls between ${pad(fromHour)} and ${pad(toHour)}: about ${s.inKwhPerDay} of its ${s.kwhPerDay} kWh a day.${s.uncoveredHours > 0 ? ` ${s.uncoveredHours} hours of the day have no full readings yet.` : ""}`,
    rule: `${r.rule} Each hour is averaged over the days with readings for it (the same basis as the pace above); needs uses on at least 2 days and readings for every hour of the day.`,
  };
}

export function checkAll(a: ClaimInput): ClaimResult[] {
  return [claimNightOnly(a), claimInverter(a), claimHotter(a)];
}

export { localTime };
