// Gemini on the /try page: read any meter's summary, turn a typed claim into one of the fixed
// checks, run it with code, and explain the verdict in plain words. The verdict and every number
// come from code; Gemini only picks the check, fills in its parameters and writes the words, and
// its words must pass the number guard.

import { type ChangeAbout, type ChangeFacts, type ClaimInput, type ClaimResult, type ShareKind, type Verdict, changeAbout, changeFacts, deniesChange, isGadget, saysLower, fromTable, judgeChange, judgeNotPower, noteHour, claimHotter, claimInverter, claimNightOnly, claimTimeShare } from "../claims";
import { type EarlierSummary, proofFor } from "../earlier";
import { powerCurve } from "../validate";
import { type FunctionDeclaration, type ToolCallTrace, geminiConfigured, runAgent } from "./gemini";
import { allowedNumbers, checkObject } from "./guard";
import { GENERIC_ADVICE, promisesSaving, saysNoEffect, saysWouldShow, unbackedDays } from "./words";

export { saysNoEffect, unbackedDays };

export const TRY_TOOLS = ["check_time_share", "check_night_only", "check_inverter", "check_hotter", "check_change", "days_to_prove"] as const;
export type TryTool = (typeof TRY_TOOLS)[number];

export interface TryAnswer {
  appliance: string;
  claimTested: string;
  /** The check whose verdict answers the claim, or "none" when no check can test it. */
  basedOn: TryTool | "none";
  explanation: string;
  nextStep: string;
}

export interface TryResult {
  /** gemini: live call; recorded: an earlier live call on the same data and question; code-only: no AI words. */
  source: "gemini" | "recorded" | "code-only";
  question: string | null;
  answer: TryAnswer | null;
  /** The verdict, always from code (the check named in basedOn). */
  verdict: Verdict | null;
  /** The code result behind the verdict. */
  check: ClaimResult | null;
  model?: string;
  trace?: ToolCallTrace[];
  /** Why there are no AI words, or why the AI words were replaced. */
  reason?: string;
  /** Set when code replaced the AI's next step, with what the AI had written. */
  nextStepWas?: string;
  /** Gemini was not available, so code read the claim itself. */
  pickedByCode?: boolean;
  /** The sentence is about a change but gives no date: the page asks for one. */
  needsDate?: boolean;
  /** Said by code when no test fits but something useful is known. */
  info?: string;
  /** Can this server ask Gemini at all? Set by the API route, so the page does not offer a live run it cannot make. */
  canLive?: boolean;
  /** The draft the number guard rejected, shown for transparency. */
  rejected?: unknown;
  at: string;
  recordedAt?: string;
}

const SCHEMA = {
  type: "object",
  properties: {
    appliance: { type: "string" },
    claimTested: { type: "string" },
    basedOn: { type: "string", enum: [...TRY_TOOLS, "none"] },
    explanation: { type: "string" },
    nextStep: { type: "string" },
  },
  required: ["appliance", "claimTested", "basedOn", "explanation", "nextStep"],
};

const SYSTEM = `You are JimatProof, an energy agent that only claims what a power meter can prove.
You get a summary of one appliance's meter readings (computed by code) and, maybe, a claim someone made about it.
Rules:
- Never compute numbers yourself. Run a check (a tool) and quote its numbers exactly.
- The tool's verdict is final. Explain it; never contradict it or soften it.
- Plain English a student or parent understands. No variable names, no statistics jargon ("luck alone would do this 3% of the time", not "p-value"). In nextStep, give a number of days only if a check returned it.
- A meter can rule out a cut of a given size; it cannot prove that something has no effect at all. Never write that a device or change "does nothing", "has no effect" or "made no real difference". Say it as "the readings rule out a cut of X% or more"; never that a cut "would have shown" or "would have been seen": how often the test finds a cut is another figure.
- The claim is only what someone said, and nobody has checked that anything was fitted or changed. Never write as if it happened: "after 14 Dec", not "after the saver was installed".
- If no check can test the claim, say so and set basedOn to "none".
- The home is in Malaysia (tropical: homes are cooled, not heated). Common large loads: air conditioners (a fixed-speed unit draws a steady 700–1,500 W and stops fully between runs; an inverter unit varies its power), water heaters, rice cookers, kettles, irons, washing machines; fridges cycle at 100–200 W.
- The next step must be about data or a test that would settle the question (how long to log, what to change and when, what to compare). No generic energy tips, no tariff or off-peak advice.`;

const hourArg = { type: "integer", description: "Local hour 0–23 (UTC+8)" };

/** What the sample house is judged on beyond its published days: results from all of them, never the readings. */
export interface LongRecord {
  changes: ChangeFacts[];
  provable: EarlierSummary["provable"];
  record: EarlierSummary["record"];
  days: EarlierSummary["days"];
  /** How many 20% cuts in running time, put in by code, are seen week against week. */
  timeSeen?: { checker: number; comparisons: number };
}

function tools(a: ClaimInput, long?: LongRecord, question: string | null = null): { decl: FunctionDeclaration; run: (args: Record<string, unknown>) => unknown }[] {
  const hour = (v: unknown) => {
    const h = Math.round(Number(v));
    if (!Number.isFinite(h) || h < 0 || h > 24) throw new Error("hour must be 0–24");
    return h % 24;
  };
  return [
    {
      decl: {
        name: "check_time_share",
        description:
          "Share of the appliance's energy used between two local hours, with a verdict. kind: 'only' = it runs only then; 'mostly' = it mostly / usually runs then; 'never' = nobody uses it then / it is off then / it never runs then; 'some' = it does run then sometimes. The window may wrap past midnight (e.g. 22 to 6).",
        parameters: {
          type: "object",
          properties: { fromHour: hourArg, toHour: hourArg, kind: { type: "string", enum: ["only", "mostly", "never", "some"] } },
          required: ["fromHour", "toHour", "kind"],
        },
      },
      run: (x) => claimTimeShare(a, hour(x.fromHour), hour(x.toHour), (["only", "mostly", "never", "some"].includes(String(x.kind)) ? x.kind : "mostly") as ShareKind),
    },
    { decl: { name: "check_night_only", description: "The fixed check for 'it only runs at night' (23:00–08:00)." }, run: () => claimNightOnly(a) },
    { decl: { name: "check_inverter", description: "Whether the power pattern looks like an inverter (varying power) or a fixed-speed unit (narrow band, full stops)." }, run: () => claimInverter(a) },
    { decl: { name: "check_hotter", description: "Whether each use runs longer when it is hotter outside (needs outdoor temperature)." }, run: () => long?.record.hotter ?? claimHotter(a) },
    {
      decl: {
        name: "check_change",
        description: "Whether a change made at a given local time worked, comparing uses after it with uses before it. Say what the claim is about: 'power' (a device, a filter, a new machine: it draws less while running), 'thermostat_setting' (a warmer temperature), 'running_time' (a timer, switching off sooner) or 'bill_or_total' (the bill, the electricity used). Only power can be called true or false. If the claim names a size (\"cut its power by 30%\"), pass it as claimedPct: the check then also tests whether a cut that big could be true.",
        parameters: { type: "object", properties: { at: { type: "string", description: "Local time of the change, YYYY-MM-DD HH:MM (UTC+8)" }, about: { type: "string", enum: ["power", "running_time", "bill_or_total", "thermostat_setting"] }, claimedPct: { type: "integer", description: "The size the claim names, percent, 10–90. Leave out if it names none." } }, required: ["at", "about"] },
      },
      run: (x) => {
        const t = Date.parse(`${String(x.at).trim().replace(" ", "T")}:00+08:00`);
        if (!Number.isFinite(t)) throw new Error("at must be YYYY-MM-DD HH:MM");
        const claimed = Math.round(Number(x.claimedPct));
        const size = Number.isFinite(claimed) && claimed >= 10 && claimed <= 90 ? claimed : null;
        const ready = long ? fromTable(long.changes, t, long.days) : null;
        const facts = ready ?? changeFacts(a.uses, t);
        const about = changeAbout(question) ?? (["running_time", "bill_or_total", "thermostat_setting"].includes(String(x.about)) ? (x.about as ChangeAbout) : "power");
        const r = about === "power" ? judgeChange(facts, "avgW", size) : judgeNotPower(facts, about, size, long?.timeSeen);
        if (claimed > 0 && claimed < 10) r.evidence += ` (You said ${claimed}%. A change under 10% is too small for this test.)`;
        if (about === "power" && isGadget(question) && !/\b(power|watts?)\b/i.test((question ?? "").replace(/power[- ]?sav\w+/gi, "")) && (r.verdict === "false" || r.verdict === "not_proven"))
          r.evidence = `A plug-in device can only save by making the machine draw less power, so that was tested. ${r.evidence}${r.verdict === "false" ? " If the bill fell by that much, most of it came from something else." : ""}`;
        // Only worth saying when the visitor named an hour.
        return /\d\s*(am|pm)\b|\d:\d\d|\bnoon\b/i.test(question ?? "") ? noteHour(r, ready, t) : r;
      },
    },
    {
      decl: {
        name: "days_to_prove",
        description: "How many days of normal use it would take to prove a cut of the given size, by rebuilding weeks from the real days.",
        parameters: { type: "object", properties: { cutPct: { type: "integer", description: "Size of the cut to detect, 5–50 %" } }, required: ["cutPct"] },
      },
      run: (x) => {
        const cut = Math.min(50, Math.max(5, Math.round(Number(x.cutPct) || 20)));
        if (long) {
          const p = proofFor(long.provable, "all", "avgW", cut);
          if (!p) return { error: "Not tested for this size." };
          return { cutPct: cut, realDays: long.days.total, daysNeeded: p.daysNeeded, points: p.caught.map((q) => ({ days: q.days, catchesPct: q.pct })), inWords: p.inWords };
        }
        const p = powerCurve(a.uses, "all", "avgW", cut, [14, 21, 28], 40);
        if (!p) return { error: "Too few uses to rebuild weeks." };
        return {
          cutPct: p.cutPct,
          realDays: p.realDays,
          daysNeeded: p.daysNeeded,
          points: p.points.map((q) => ({ days: q.days, catchesPct: Math.round(q.rate * 100), falseSavingPct: Math.round(q.falseRate * 100) })),
        };
      },
    },
  ];
}

/** What Gemini sees besides the tools: small, and every number in it computed by code. */
export function tryFacts(a: ClaimInput, long?: LongRecord) {
  const s = a.signature;
  const days = new Set(a.uses.map((u) => u.day));
  const temps = a.uses.filter((u) => u.tempC !== null).length;
  return {
    readingsSummary: long
      ? { uses: long.record.uses, days: long.days.total, firstDay: long.days.first, lastDay: long.days.last, usesWithOutdoorTemperature: long.record.uses }
      : {
      uses: a.uses.length,
      days: days.size,
      firstDay: [...days].sort()[0] ?? null,
      lastDay: [...days].sort().at(-1) ?? null,
      usesWithOutdoorTemperature: temps,
    },
    power: { whileRunningW: s.stepW, mostRunsFromW: s.stepP10W, mostRunsToW: s.stepP90W, standbyW: s.standbyW, typicalRunMin: s.medianRunMin, typicalPauseMin: Number.isFinite(s.medianPauseMin) ? s.medianPauseMin : null },
    pace: { kwhPerDay: a.pace.perDay, sharePct: { "daytime 08–18": a.pace.sharePct.day, "evening 18–23": a.pace.sharePct.evening, "late night 23–08": a.pace.sharePct.night } },
    totals: { onHours: s.totalOnHours, kwh: s.totalKwh, overDays: s.days },
  };
}

const NEGATION = /\b(no ?one|no ?body|never|not|isn'?t|doesn'?t|don'?t|off|none)\b|n't\b/i;

/**
 * Deterministic check that Gemini picked the right kind of time-window test: a claim that says
 * "nobody / never / off" must be tested as "never", and "never" needs such words.
 */
export function kindMismatch(question: string | null, trace: ToolCallTrace[], basedOn: TryAnswer["basedOn"]): string | null {
  if (!question || basedOn !== "check_time_share") return null;
  const call = [...trace].reverse().find((x) => x.name === "check_time_share");
  const kind = String(call?.args.kind ?? "");
  const negative = NEGATION.test(question);
  if (negative && kind !== "never")
    return `The claim says nobody / never / off, but Gemini tested "${kind}" instead of "never", so its answer was not used.`;
  if (!negative && kind === "never") return `Gemini tested "never" for a claim that does not say nobody / never / off, so its answer was not used.`;
  return null;
}

/** The verdict always comes from the code result of the check Gemini named. */
function codeResultFor(trace: ToolCallTrace[], basedOn: TryAnswer["basedOn"]): ClaimResult | null {
  if (basedOn === "none" || basedOn === "days_to_prove") return null;
  const hit = [...trace].reverse().find((t) => t.name === basedOn && t.result && typeof t.result === "object" && "verdict" in (t.result as object));
  return hit ? (hit.result as ClaimResult) : null;
}

/** Says how to find out the length of a fair test, when the AI made one up. */
export const ASK_PROOF = "Ask for proof: a week of meter readings before and a week after, on the same appliance.";
export const ASK_POWER = "Ask the same thing about its power, which this meter can judge. For hours or the bill, no short test settles it, because habits change from week to week.";
export const PLAN_TEST = "Log one full week as normal, make the change, then log one full week after it. More weeks on each side make the answer firmer.";
export const ASK_CHANGE = "This only says when it runs. To test a change, say what was done, on which date, and how much power it should have cut.";
export const ASK_DAYS = 'Keep logging. To see how long a fair test takes on this meter, ask "How many days would I need to prove a 20% cut?"';

export async function runTryAgent(a: ClaimInput, question: string | null, long?: LongRecord): Promise<TryResult> {
  const at = new Date().toISOString();
  const q = question?.trim() || null;
  if (!geminiConfigured()) return withoutGemini(a, q, "The AI is switched off on this public copy.", long);
  // Two kinds of sentence that no model should answer here: about another machine, and about a change that did not happen.
  if (q && ((long && otherMachine(q)) || deniesChange(q))) return withoutGemini(a, q, "Read by code.", long);
  const facts = tryFacts(a, long);
  const prompt = q
    ? `Meter summary (computed by code): ${JSON.stringify(facts)}
Someone says about this appliance: "${q.slice(0, 300)}"
1. Leave "appliance" as an empty string: this answer is only about the claim.
2. Restate the claim as something the meter can test, run the one check that tests it (fill in hours, kind, time or cut size from the claim), and set basedOn to that check.
3. Explain the check's verdict in 2–3 plain sentences with its numbers. Then one next step: if the verdict is not proven, what would settle it; if it is true or false, one practical tip that follows from it (never "log more days").`
    : `Meter summary (computed by code): ${JSON.stringify(facts)}
No claim was typed. Read this meter for a non-engineer:
1. Say in a few words what appliance this most likely is, from its power and pattern.
2. Run check_inverter and check_time_share for the window with the most energy (kind "mostly"), and set basedOn to check_time_share; claimTested is that window claim.
3. Explain what the meter shows in 2–3 plain sentences with the checks' numbers, and one next step.`;
  try {
    const { answer, trace, model } = await runAgent<TryAnswer>({ system: SYSTEM, prompt, tools: tools(a, long, q), schema: SCHEMA, maxToolCalls: 4, quick: Boolean(q) });
    const g = checkObject(answer, allowedNumbers({ facts, trace, question: q }));
    const check = codeResultFor(trace, answer.basedOn);
    const { nextStep, ...rest } = answer;
    const known = allowedNumbers({ facts, trace, question: q });
    const safeStep = check?.id === "change-other" && check.verdict === "not_proven" ? ASK_POWER : check?.id === "change" && check.verdict === "false" ? ASK_PROOF : ASK_DAYS;
    if (!g.ok && checkObject(rest, known).ok && check) answer.nextStep = safeStep; // only the suggestion had a made-up number
    else if (!g.ok)
      return { source: "code-only", question: q, answer: null, verdict: check?.verdict ?? null, check, model, trace, rejected: answer, reason: `Number guard rejected figures not in the code's results: ${g.unknown.join(", ")}`, at };
    if (q && answer.basedOn === "none") {
      const byCode = withoutGemini(a, q, "", long);
      if (!byCode.verdict && (byCode.needsDate || byCode.info)) return { source: "gemini", question: q, answer, verdict: null, check: null, model, trace, at, needsDate: byCode.needsDate, info: byCode.info };
    }
    const mismatch = kindMismatch(q, trace, answer.basedOn);
    if (mismatch) return { source: "code-only", question: q, answer: null, verdict: null, check: null, model, trace, rejected: answer, reason: mismatch, at };
    if (answer.basedOn !== "none" && answer.basedOn !== "days_to_prove" && !check)
      return { source: "code-only", question: q, answer: null, verdict: null, check: null, model, trace, rejected: answer, reason: `Gemini cited ${answer.basedOn} without running it, so its answer was not used.`, at };
    if (answer.nextStep === safeStep && nextStep !== safeStep) return { source: "gemini", question: q, answer, nextStepWas: nextStep, verdict: check?.verdict ?? null, check, model, trace, at };
    if (answer.basedOn === "check_change" && check?.verdict !== "true") {
      if (saysNoEffect(answer.explanation))
        return { source: "code-only", question: q, answer: null, verdict: check?.verdict ?? null, check, model, trace, rejected: answer, reason: "Gemini wrote that the change has no effect at all, which a meter cannot show, so its words were not used.", at };
      if (saysWouldShow(answer.explanation))
        return { source: "code-only", question: q, answer: null, verdict: check?.verdict ?? null, check, model, trace, rejected: answer, reason: "Gemini wrote that a cut would surely have been seen. The test only says which cuts these readings rule out, so its words were not used.", at };
      if (saysNoEffect(answer.nextStep) || (check?.verdict === "false" && promisesSaving(answer.nextStep)))
        return { source: "gemini", question: q, answer: { ...answer, nextStep: safeStep }, nextStepWas: answer.nextStep, verdict: check?.verdict ?? null, check, model, trace, at };
    }
    // Gemini answered this one with "14 days" and nothing else.
    if (answer.basedOn === "days_to_prove") return { source: "gemini", question: q, answer: { ...answer, nextStep: PLAN_TEST }, nextStepWas: answer.nextStep, verdict: null, check: null, model, trace, at };
    // Shifting use to another hour or to solar power is generic advice, and no check here says it would save anything.
    if ((answer.basedOn === "check_time_share" || answer.basedOn === "check_night_only") && GENERIC_ADVICE.test(answer.nextStep))
      return { source: "gemini", question: q, answer: { ...answer, nextStep: ASK_CHANGE }, nextStepWas: answer.nextStep, verdict: check?.verdict ?? null, check, model, trace, at };
    // Sending people back to the bill is the very habit this page argues against.
    if (unbackedDays(answer.nextStep, trace) || (answer.basedOn === "check_change" && (check?.id === "change-other" || /\bbills?\b/i.test(answer.nextStep))))
      return { source: "gemini", question: q, answer: { ...answer, nextStep: safeStep }, nextStepWas: answer.nextStep, verdict: check?.verdict ?? null, check, model, trace, at };
    return { source: "gemini", question: q, answer, verdict: check?.verdict ?? null, check, model, trace, at };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error("Gemini:", message);
    return withoutGemini(a, q, message.startsWith("All Gemini models") ? "All of the Gemini models this page uses are busy or out of free quota right now." : `Gemini call failed: ${message}`, long);
  }
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** The date, hour and size in a claim such as "fitted on 14 Dec at 8 am cut its power by 30%". Null without a date. */
export function readChange(question: string, lastUse: number): { at: string; claimedPct: number | null } | null {
  const d = question.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*/i);
  const m = question.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+(\d{1,2})(?:st|nd|rd|th)?\b/i);
  const day = Number(d?.[1] ?? m?.[2]);
  const month = MONTHS.indexOf(String(d?.[2] ?? m?.[1]).toLowerCase());
  if (!day || day > 31 || month < 0) return null;
  const h = question.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i);
  const hour = h ? (Number(h[1]) % 12) + (h[3].toLowerCase() === "pm" ? 12 : 0) : /\bnoon\b/i.test(question) ? 12 : 8;
  const pad = (n: number) => String(n).padStart(2, "0");
  const text = (year: number) => `${year}-${pad(month + 1)}-${pad(day)} ${pad(hour)}:${h?.[2] ?? "00"}`;
  const year = new Date(lastUse + 8 * 3_600_000).getUTCFullYear();
  // No year in the claim: the latest such date that is not after the readings end.
  const late = Date.parse(`${text(year).replace(" ", "T")}:00+08:00`) > lastUse;
  const pct = question.match(/(\d{1,2})\s*(?:%|per ?cent)/i) ?? (/\bhalf\b|\bhalved\b/i.test(question) ? ["", "50"] : /\ba third\b/i.test(question) ? ["", "33"] : /\ba quarter\b/i.test(question) ? ["", "25"] : null);
  return { at: text(late ? year - 1 : year), claimedPct: pct ? Number(pct[1]) : null };
}

/** "It mostly runs while we sleep", "nobody uses it between 9 am and 5 pm": the hours and the kind of claim. Null if unclear. */
export function readHours(question: string): { fromHour: number; toHour: number; kind: ShareKind } | null {
  let q = question.toLowerCase();
  let hours: [number, number] | null = null;
  // "after midnight", "after 10 pm": until six in the morning. Taken out first, because "after" alone marks a change.
  const late = q.match(/\b(?:after|past)\s+(midnight|(\d{1,2})\s*pm)\b/);
  if (late && (!late[2] || Number(late[2]) >= 8)) {
    hours = [late[2] ? (Number(late[2]) % 12) + 12 : 0, 6];
    q = q.replace(late[0], " ");
  }
  // About a change, a cause, a comparison or leaving it on without a break: not simply about when it runs.
  if (/\b(sav(e|es|ed|ing|ings)|cut|cuts|less|more|cheaper|wast(e|es|ing)|bill|money|since|after|before|because|why|hotter|warmer|longer|leav(e|es|ing)|left|all (day|night)|than)\b|%/.test(q)) return null;
  const clock = (h: string, ap?: string) => (Number(h) % 12) + (ap === "pm" ? 12 : 0);
  const m = q.match(/\b(\d{1,2})(?::00)?\s*(am|pm)?\s*(?:to|and|-|–|until|till)\s*(\d{1,2})(?::00)?\s*(am|pm)?\b/);
  if (!hours && m && Number(m[1]) <= 24 && Number(m[3]) <= 24) {
    const [, a, ap, b, bp] = m;
    if (ap || bp) hours = [clock(a, ap ?? (Number(a) % 12 < Number(b) % 12 ? bp : bp === "pm" ? "am" : "pm")), clock(b, bp ?? ap)];
    else if (Number(a) > 12 || Number(b) > 12) hours = [Number(a) % 24, Number(b) % 24];
    else if (Number(a) === 9 && Number(b) === 5) hours = [9, 17];
  }
  const named: [RegExp, [number, number]][] = [
    [/\boffice hours?\b/, [9, 17]],
    [/\b(sleep|sleeping|asleep|overnight|(at|by|every|late at|during the) night|nights?)\b/, [23, 8]],
    [/\bevenings?\b/, [18, 23]],
    [/\bafternoons?\b/, [12, 18]],
    [/\bmornings?\b/, [6, 12]],
    [/\b(daytime|during the day|by day)\b/, [8, 18]],
  ];
  hours ??= named.find(([re]) => re.test(q))?.[1] ?? null;
  if (!hours || hours[0] === hours[1]) return null;
  const kind: ShareKind = NEGATION.test(q) ? "never" : /\bonly\b/.test(q) ? "only" : /\b(most|mostly|mainly|usually|normally)\b/.test(q) ? "mostly" : "some";
  return { fromHour: hours[0], toHour: hours[1], kind };
}

/** The sample is an air conditioner: a claim about a fridge must not be answered from it. */
export function otherMachine(question: string): string | null {
  if (/\b(air ?con\w*|air[- ]?conditioners?|a\/?c|aircond?)\b/i.test(question)) return null;
  return question.match(/\b(fridge|refrigerator|freezer|washing machine|washer|dryer|kettle|rice cooker|oven|microwave|tv|television|computer|laptop|lamps?|lights?|bulbs?|water heater|shower|fan(?! speed))\b/i)?.[0].toLowerCase() ?? null;
}

/**
 * "It uses less since I cleaned it last week", "it halved my bill": something is said to be lower, but there is no date the
 * readings can be split at, so the page asks for one. Not for questions that want advice, for two habits compared ("cheaper
 * than turning it off"), or for one time of day against another.
 */
export function changeWithoutDate(question: string): boolean {
  if (!saysLower(question)) return false;
  if (/^\s*(how|what|which|why|when|where|who|should|can (i|we|you))\b/i.test(question) || /\bthan (turning|switching|leaving|running|using|keeping)\b/i.test(question)) return false;
  const changed = /\b(since|after|now|clean\w*|fitt?(ed|ing)?|install\w*|replac\w*|servic\w*|repair\w*|fix\w*|bought|switched|changed|set(ting)?|new|timers?|filters?|curtains?|thermostat)\b/i.test(question);
  if (/\b(mornings?|afternoons?|evenings?|nights?|midnight|daytime|weekends?|weekdays?)\b/i.test(question) && !changed) return false;
  // A general question or a condition ("Is it cheaper to leave it on?", "less when it rains") is not about a change.
  if (/^\s*(is|are|do|does|did|will|would)\b/i.test(question) && !changed) return false;
  if (/\b(when|if|while)\b/i.test(question) && !changed) return false;
  return changed || /\b(it|electric(ity)?|energy|power|bills?|kwh|watts?|consum\w+|usage|air ?con\w*|air[- ]?conditioners?|a\/?c)\b/i.test(question);
}

const GADGET_INFO =
  "Nobody measured that device here, so there is no True or False. What is known: Malaysia's Energy Commission says it has never approved an energy-saving device. When the UK consumer group Which? tested eight plug-in ones in 2025, it found no evidence that they worked. When UTeM researchers tested one that was advertised to save 15% to 40%, they put the saving at about 3%. To check yours, you need power readings from the same machine: a week before and a week after.";

/** With Gemini busy, capped or missing, code can still read the simplest claims. No AI words, and the page says so. */
export function withoutGemini(a: ClaimInput, question: string | null, reason: string, long?: LongRecord): TryResult {
  const at = new Date().toISOString();
  const none: TryResult = { source: "code-only", question, answer: null, verdict: null, check: null, reason, at };
  if (!question || a.uses.length === 0) return none;
  const change = readChange(question, long ? Date.parse(`${long.days.last}T23:59:00+08:00`) : Math.max(...a.uses.map((u) => u.end)));
  const hours = readHours(question);
  // The question most visitors really have. Without a date no test can answer it, so say what is known and what would.
  if (!change && isGadget(question)) return { ...none, info: GADGET_INFO };
  const other = long ? otherMachine(question) : null;
  if (other) return { ...none, info: `This sample is an air conditioner, so it has no answer about your ${other}. To check that, load a file from a meter on it.` };
  const run = (name: TryTool, args: Record<string, unknown>) => tools(a, long, question).find((t) => t.decl.name === name)!.run(args) as ClaimResult;
  const check = change ? run("check_change", { at: change.at, claimedPct: change.claimedPct ?? undefined }) : /\binverter\b/i.test(question) && !saysLower(question) ? run("check_inverter", {}) : /\b(hotter|hot days?|warmer)\b/i.test(question) ? run("check_hotter", {}) : hours ? run("check_time_share", { ...hours }) : null;
  if (check && change && deniesChange(question)) return { ...none, info: `Your sentence says that it did not change. The test only checks claims that something got lower, so there is no True or False. What the meter saw: ${check.evidence}` };
  if (!check && changeWithoutDate(question)) return { ...none, needsDate: true, info: "From which day? The test compares the readings before and after a change, so it needs the date." };
  return check ? { ...none, verdict: check.verdict, check, pickedByCode: true } : none;
}

/** Validate and trim what the browser sends (it computed these from the CSV with the same code). */
export function parseTryInput(body: unknown): ClaimInput {
  const b = body as { signature?: Record<string, unknown>; pace?: Record<string, unknown>; uses?: unknown[] };
  if (!b || typeof b !== "object" || !b.signature || !b.pace || !Array.isArray(b.uses)) throw new Error("Expected signature, pace and uses.");
  if (b.uses.length > 600) throw new Error("Too many uses (over 600); use a shorter file.");
  const num = (v: unknown, name: string) => {
    const n = Number(v);
    if (!Number.isFinite(n)) throw new Error(`${name} is not a number`);
    return n;
  };
  const sig = b.signature;
  const signature = {
    standbyW: num(sig.standbyW, "standbyW"),
    onThresholdW: num(sig.onThresholdW, "onThresholdW"),
    runCount: num(sig.runCount, "runCount"),
    sessionCount: num(sig.sessionCount, "sessionCount"),
    stepW: num(sig.stepW, "stepW"),
    stepP10W: num(sig.stepP10W, "stepP10W"),
    stepP90W: num(sig.stepP90W, "stepP90W"),
    medianRunMin: num(sig.medianRunMin, "medianRunMin"),
    longestRunMin: num(sig.longestRunMin, "longestRunMin"),
    medianSessionMin: num(sig.medianSessionMin, "medianSessionMin"),
    medianPauseMin: sig.medianPauseMin === null ? Number.NaN : Number(sig.medianPauseMin),
    hourShare: Array.isArray(sig.hourShare) ? sig.hourShare.slice(0, 8).map((v, i) => num(v, `hourShare[${i}]`)) : [],
    totalOnHours: num(sig.totalOnHours, "totalOnHours"),
    totalKwh: num(sig.totalKwh, "totalKwh"),
    days: num(sig.days, "days"),
  };
  const p = b.pace as { perDay?: unknown; sharePct?: Record<string, unknown>; parts?: { id?: unknown; label?: unknown; kwhPerDay?: unknown; days?: unknown }[] };
  const pace = {
    perDay: num(p.perDay, "perDay"),
    sharePct: Object.fromEntries(["day", "evening", "night"].map((k) => [k, num(p.sharePct?.[k] ?? 0, `sharePct.${k}`)])),
    parts: (p.parts ?? []).slice(0, 3).map((x) => ({ id: String(x.id), label: String(x.label).slice(0, 40), kwhPerDay: num(x.kwhPerDay, "kwhPerDay"), days: num(x.days, "days") })),
  };
  const uses = b.uses.map((v, i) => {
    const u = v as Record<string, unknown>;
    const start = num(u.start, `uses[${i}].start`);
    const end = num(u.end, `uses[${i}].end`);
    if (end < start || end - start > 2 * 86_400_000) throw new Error(`uses[${i}] has a bad time range`);
    return {
      id: String(u.id).slice(0, 40),
      start,
      end,
      day: String(u.day).slice(0, 10),
      minutes: num(u.minutes, "minutes"),
      onMinutes: num(u.onMinutes, "onMinutes"),
      kwh: num(u.kwh, "kwh"),
      avgW: num(u.avgW, "avgW"),
      tempC: u.tempC === null || u.tempC === undefined ? null : num(u.tempC, "tempC"),
      rainMm: u.rainMm === null || u.rainMm === undefined ? null : num(u.rainMm, "rainMm"),
    };
  });
  const h = (b as { hourly?: { kwh?: unknown[]; days?: unknown[] } }).hourly;
  if (!h || !Array.isArray(h.kwh) || !Array.isArray(h.days) || h.kwh.length !== 24 || h.days.length !== 24) throw new Error("Expected an hourly profile of 24 hours.");
  const hourly = { kwh: h.kwh.map((v, i) => num(v, `hourly.kwh[${i}]`)), days: h.days.map((v, i) => num(v, `hourly.days[${i}]`)) };
  return { signature, pace, uses, hourly };
}

