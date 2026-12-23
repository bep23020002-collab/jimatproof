// Gemini on the /try page: read any meter's summary, turn a typed claim into one of the fixed
// checks, run it with code, and explain the verdict in plain words. The verdict and every number
// come from code; Gemini only picks the check, fills in its parameters and writes the words, and
// its words must pass the number guard.

import { type ChangeFacts, type ClaimInput, type ClaimResult, type ShareKind, type Verdict, claimChange, fromTable, judgeChange, claimHotter, claimInverter, claimNightOnly, claimTimeShare } from "../claims";
import { type EarlierSummary, proofFor } from "../earlier";
import { powerCurve } from "../validate";
import { type FunctionDeclaration, type ToolCallTrace, geminiConfigured, runAgent } from "./gemini";
import { allowedNumbers, checkObject } from "./guard";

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
- A meter can rule out a cut of a given size; it cannot prove that something has no effect at all. Never write that a device or change "does nothing", "has no effect" or "made no real difference".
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
}

function tools(a: ClaimInput, long?: LongRecord): { decl: FunctionDeclaration; run: (args: Record<string, unknown>) => unknown }[] {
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
        description: "Whether a change made at a given local time cut the appliance's average power per use, comparing uses after it with uses before it. If the claim names a size (\"cut its power by 30%\"), pass it as claimedPct: the check then also tests whether a cut that big could be true.",
        parameters: { type: "object", properties: { at: { type: "string", description: "Local time of the change, YYYY-MM-DD HH:MM (UTC+8)" }, claimedPct: { type: "integer", description: "The size the claim names, percent, 10–90. Leave out if it names none." } }, required: ["at"] },
      },
      run: (x) => {
        const t = Date.parse(`${String(x.at).trim().replace(" ", "T")}:00+08:00`);
        if (!Number.isFinite(t)) throw new Error("at must be YYYY-MM-DD HH:MM");
        const claimed = Math.round(Number(x.claimedPct));
        const size = Number.isFinite(claimed) && claimed >= 10 && claimed <= 90 ? claimed : null;
        const ready = long ? fromTable(long.changes, t, long.days) : null;
        return ready ? judgeChange(ready, "avgW", size) : claimChange(a, t, "avgW", "all", size);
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

const NEGATION = /\b(no ?one|nobody|never|not|isn'?t|doesn'?t|don'?t|off|none)\b|n't\b/i;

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
export const ASK_DAYS = 'Keep logging. To see how long a fair test takes on this meter, ask "How many days would I need to prove a 20% cut?"';

/**
 * A number of days in the next step must come from days_to_prove. The number guard cannot see this: "you would need
 * 5 days" passes it when the check happened to count 5 uses. Gemini wrote exactly that, twice, with 12 and with 5.
 */
export function unbackedDays(nextStep: string, trace: ToolCallTrace[]): boolean {
  const said = [...nextStep.matchAll(/(\d+)\s*(?:more |full |normal |extra |-)?\s*days?\b/gi)].map((m) => Number(m[1]));
  if (said.length === 0) return false;
  const known = new Set<number>();
  for (const t of trace)
    if (t.name === "days_to_prove") {
      const r = t.result as { daysNeeded?: number | null; points?: { days: number }[] } | null;
      if (r?.daysNeeded) known.add(r.daysNeeded);
      for (const p of r?.points ?? []) known.add(p.days);
    }
  return said.some((d) => !known.has(d));
}

/** "Not 30%" is not "nothing": the check rules out cuts above a size, never every cut. */
export function saysNoEffect(text: string): boolean {
  return /\b(no|zero|without( any)?) (real |actual |measurable |meaningful |significant )?(effect|difference|impact|benefit|savings?)\b|\b(does|did|do) (nothing|not (work|reduce|cut|save|lower))\b|\b(doesn't|didn't) (work|reduce|cut|save|lower|do anything)\b/i.test(text);
}

export async function runTryAgent(a: ClaimInput, question: string | null, long?: LongRecord): Promise<TryResult> {
  const at = new Date().toISOString();
  const q = question?.trim() || null;
  if (!geminiConfigured()) return { source: "code-only", question: q, answer: null, verdict: null, check: null, reason: "No Gemini API key on this server.", at };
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
    const { answer, trace, model } = await runAgent<TryAnswer>({ system: SYSTEM, prompt, tools: tools(a, long), schema: SCHEMA, maxToolCalls: 4 });
    const g = checkObject(answer, allowedNumbers({ facts, trace, question: q }));
    const check = codeResultFor(trace, answer.basedOn);
    const { nextStep, ...rest } = answer;
    const known = allowedNumbers({ facts, trace, question: q });
    const safeStep = check?.id === "change" && check.verdict === "false" ? ASK_PROOF : ASK_DAYS;
    if (!g.ok && checkObject(rest, known).ok && check) answer.nextStep = safeStep; // only the suggestion had a made-up number
    else if (!g.ok)
      return { source: "code-only", question: q, answer: null, verdict: check?.verdict ?? null, check, model, trace, rejected: answer, reason: `Number guard rejected figures not in the code's results: ${g.unknown.join(", ")}`, at };
    const mismatch = kindMismatch(q, trace, answer.basedOn);
    if (mismatch) return { source: "code-only", question: q, answer: null, verdict: null, check: null, model, trace, rejected: answer, reason: mismatch, at };
    if (answer.basedOn !== "none" && answer.basedOn !== "days_to_prove" && !check)
      return { source: "code-only", question: q, answer: null, verdict: null, check: null, model, trace, rejected: answer, reason: `Gemini cited ${answer.basedOn} without running it, so its answer was not used.`, at };
    if (answer.nextStep === safeStep && nextStep !== safeStep) return { source: "gemini", question: q, answer, nextStepWas: nextStep, verdict: check?.verdict ?? null, check, model, trace, at };
    if (answer.basedOn === "check_change" && check?.verdict !== "true") {
      if (saysNoEffect(answer.explanation))
        return { source: "code-only", question: q, answer: null, verdict: check?.verdict ?? null, check, model, trace, rejected: answer, reason: "Gemini wrote that the change has no effect at all, which a meter cannot show, so its words were not used.", at };
      if (saysNoEffect(answer.nextStep))
        return { source: "gemini", question: q, answer: { ...answer, nextStep: safeStep }, nextStepWas: answer.nextStep, verdict: check?.verdict ?? null, check, model, trace, at };
    }
    if (unbackedDays(answer.nextStep, trace))
      return { source: "gemini", question: q, answer: { ...answer, nextStep: safeStep }, nextStepWas: answer.nextStep, verdict: check?.verdict ?? null, check, model, trace, at };
    return { source: "gemini", question: q, answer, verdict: check?.verdict ?? null, check, model, trace, at };
  } catch (e) {
    return { source: "code-only", question: q, answer: null, verdict: null, check: null, reason: `Gemini call failed: ${e instanceof Error ? e.message : String(e)}`, at };
  }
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

