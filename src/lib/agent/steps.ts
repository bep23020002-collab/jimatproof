// The agent's four LLM decisions, each with a deterministic fallback.
//   identify  – what appliance is this, from its power signature?
//   label     – read the appliance's rating label photo; does it match the meter?
//   plan      – pick ONE change that fits the owner's routine (tool-using loop)
//   explain   – why did each day after the change pass or fail?
// Numbers always come from code; the number guard rejects any figure the model made up.

import { WINDOWS } from "../days";
import type { MvResult } from "../mv";
import { USE_METRIC, type UseMetric, type UseResult } from "../mvUses";
import { round } from "../readings";
import { proofFor } from "../earlier";
import { type Facts, type SavingEstimate, estimateSaving } from "./facts";
import { type ToolCallTrace, geminiConfigured, runAgent } from "./gemini";
import { allowedNumbers, checkObject } from "./guard";

export type Source = "gemini" | "template" | "template-guard";

export interface StepResult<T> {
  output: T;
  source: Source;
  model?: string;
  trace?: ToolCallTrace[];
  /** Why the template was used, if it was. */
  fallbackReason?: string;
  /** The model's draft when the number guard rejected it (shown for transparency). */
  rejected?: unknown;
  at: string;
}

const SYSTEM = `You are JimatProof, an energy agent for a household in Sarawak, Malaysia.
You work from summaries of a real GridGuard power meter. Rules:
- Never compute money or energy yourself. Use tools or the numbers given. Quote numbers exactly as given.
- Be concrete and brief. Plain English a student or parent understands.
- Respect the owner's comfort and safety. Suggest ONE change at a time. Never suggest unplugging fridges, routers or medical devices.
- Say when you are unsure.`;

async function withFallback<T>(
  facts: unknown,
  llm: () => Promise<{ answer: T; trace?: ToolCallTrace[]; model: string }>,
  template: () => T,
): Promise<StepResult<T>> {
  const at = new Date().toISOString();
  if (!geminiConfigured()) return { output: template(), source: "template", fallbackReason: "No Gemini API key on this server.", at };
  try {
    const { answer, trace, model } = await llm();
    const g = checkObject(answer, allowedNumbers({ facts, trace }));
    if (!g.ok)
      return { output: template(), source: "template-guard", model, trace, rejected: answer, fallbackReason: `Number guard rejected figures not in the facts: ${g.unknown.join(", ")}`, at };
    return { output: answer, source: "gemini", model, trace, at };
  } catch (e) {
    return { output: template(), source: "template", fallbackReason: `Gemini call failed: ${e instanceof Error ? e.message : String(e)}`, at };
  }
}

// ---------------- identify ----------------

export interface Identification {
  appliance: string;
  confidence: "high" | "medium" | "low";
  evidence: string[];
  /** Where the owner's own account disagrees with the meter, with the meter evidence. */
  conflicts: string[];
  questionForOwner: string;
}

const IDENTIFY_SCHEMA = {
  type: "object",
  properties: {
    appliance: { type: "string" },
    confidence: { type: "string", enum: ["high", "medium", "low"] },
    evidence: { type: "array", items: { type: "string" } },
    conflicts: { type: "array", items: { type: "string" } },
    questionForOwner: { type: "string" },
  },
  required: ["appliance", "confidence", "evidence", "conflicts", "questionForOwner"],
};

/** Share of the appliance's energy in each window, over all days (deterministic). */
export function windowShares(facts: Facts): Record<string, number> {
  // Same numbers as the page summary: each part of the day averaged over the days that cover it.
  return facts.billing.pace.sharePct;
}

/**
 * Deterministic cross-check of what the owner says against the signature. An inverter air
 * conditioner varies its power; a narrow power band with full stops between runs looks fixed-speed.
 */
export function signatureConflicts(s: Facts["signature"], ownerAppliance: string | null): string[] {
  const out: string[] = [];
  if (ownerAppliance && /inverter/i.test(ownerAppliance) && s.stepW > 0 && (s.stepP90W - s.stepP10W) / s.stepW < 0.2 && s.medianPauseMin > 0)
    out.push(
      `Meter check: the owner names an inverter model, but this load stays in a narrow ${s.stepP10W}–${s.stepP90W} W band and switches fully off between runs (about ${s.medianPauseMin} min pauses), which looks like a fixed-speed unit.`,
    );
  return out;
}

export async function identify(facts: Facts, ownerAppliance: string | null = null): Promise<StepResult<Identification>> {
  const r = await identifyRaw(facts, ownerAppliance);
  const extra = signatureConflicts(facts.signature, ownerAppliance).filter((c) => !r.output.conflicts.includes(c));
  return extra.length ? { ...r, output: { ...r.output, conflicts: [...r.output.conflicts, ...extra] } } : r;
}

function identifyRaw(facts: Facts, ownerAppliance: string | null): Promise<StepResult<Identification>> {
  const s = facts.signature;
  const blocks = ["00–03", "03–06", "06–09", "09–12", "12–15", "15–18", "18–21", "21–24"];
  const shares = windowShares(facts);
  const ctx = {
    signature: { ...s, hourShareLabels: blocks },
    energySharePct: { "daytime 08–18": shares.day, "evening 18–23": shares.evening, "late night 23–08": shares.night },
    energySharesCover: facts.allDays ? `all ${facts.allDays.days} days of this meter (${facts.allDays.first} to ${facts.allDays.last}); the uses list covers only the ${facts.allDays.publishedDays} published days` : "the published days",
    uses: facts.uses.map((u) => ({ start: u.start, end: u.end, minutes: u.minutes, kwh: u.kwh, avgW: u.avgW })),
    ownerSays: facts.household.notes || "nothing yet",
    ownerSaysTheApplianceIs: ownerAppliance ?? "not said yet",
    publishedSpec: facts.applianceSpec ?? "not known",
  };
  const nightOnly = /night|晚上|夜/i.test(facts.household.notes) && /only|只/i.test(facts.household.notes);
  return withFallback(
    ctx,
    () =>
      runAgent<Identification>({
        system: SYSTEM,
        prompt: `This is the one large load on meter "${facts.meterName}" (a single circuit in a Sarawak home), and what its owner has told us.
${JSON.stringify(ctx)}
1. What appliance is it most likely to be? Write for a non-engineer: no variable names (say "most runs draw 830–945 W", not "P10/P90"), and use the energy shares exactly as given. If the owner named the model, check whether the meter's signature fits it (an inverter air conditioner varies its power instead of only switching on and off) and say so. Give 2–4 short evidence points that cite the numbers (write shares as percentages) and a confidence.
2. Compare the owner's CURRENT account ("ownerSays") with the meter. Earlier, already-corrected statements are not conflicts. If they disagree (for example about WHEN or HOW MUCH the appliance runs), list each disagreement in "conflicts" with the meter evidence (dates, local times, kWh). Do not assume either side is wrong: the meter may be on a different circuit, another person may use the appliance, or the owner may be generalising. Only list a conflict when the owner's current account cannot be true given the meter; a vague account ("sometimes") is not a conflict, and use by other people the notes mention (housemates, family) is not a conflict. Leave "conflicts" empty if they agree.
3. Ask ONE question that would settle the biggest uncertainty about the appliance or the meter. Never ask the owner to name, watch or report on other people (housemates, family).`,
        schema: IDENTIFY_SCHEMA,
      }),
    () => ({
      appliance: ownerAppliance
        ? `${ownerAppliance} (as the owner says)`
        : s.stepW >= 600 && s.medianPauseMin > 0 && s.medianPauseMin <= 20
          ? "Air conditioner (about 1 HP)"
          : "Large resistive or motor load",
      confidence: s.medianPauseMin > 0 ? "medium" : "low",
      evidence: [
        `Draws about ${s.stepW} W above standby while running (most runs ${s.stepP10W}–${s.stepP90W} W).`,
        `Runs last about ${s.medianRunMin} min with ${s.medianPauseMin} min pauses, like a thermostat cycling.`,
        `Ran ${s.totalOnHours} h over ${s.days} days.`,
      ],
      conflicts:
        nightOnly && shares.day + shares.evening > 30
          ? [`The owner says it runs only at night, but ${shares.day}% of its energy on this meter was used between 08:00 and 18:00.`]
          : [],
      questionForOwner: nightOnly ? "Is this meter on your own room's air conditioner, and does anyone else use it during the day?" : "Is this circuit your air conditioner? What is the rated power on its label?",
    }),
  );
}

// ---------------- label photo ----------------

export interface LabelReading {
  found: boolean;
  ratedInputW: number | null;
  ratedCurrentA: number | null;
  ratedVoltageV: number | null;
  coolingCapacity: string | null;
  model: string | null;
  notes: string;
}

export interface LabelCheck {
  label: LabelReading;
  /** Measured typical running power (from the meter) vs the label, deterministic. */
  measuredW: number;
  expectedW: number | null;
  differencePct: number | null;
  verdict: "match" | "mismatch" | "unknown";
}

const LABEL_SCHEMA = {
  type: "object",
  properties: {
    found: { type: "boolean" },
    ratedInputW: { type: "number", nullable: true },
    ratedCurrentA: { type: "number", nullable: true },
    ratedVoltageV: { type: "number", nullable: true },
    coolingCapacity: { type: "string", nullable: true },
    model: { type: "string", nullable: true },
    notes: { type: "string" },
  },
  required: ["found", "ratedInputW", "ratedCurrentA", "ratedVoltageV", "coolingCapacity", "model", "notes"],
};

export async function readLabel(facts: Facts, image: { mimeType: string; data: string }): Promise<StepResult<LabelCheck>> {
  const at = new Date().toISOString();
  const measuredW = facts.signature.stepW;
  if (!geminiConfigured())
    return {
      output: { label: { found: false, ratedInputW: null, ratedCurrentA: null, ratedVoltageV: null, coolingCapacity: null, model: null, notes: "Needs Gemini to read the photo." }, measuredW, expectedW: null, differencePct: null, verdict: "unknown" },
      source: "template",
      fallbackReason: "No Gemini API key on this server.",
      at,
    };
  try {
    const { answer, model } = await runAgent<LabelReading>({
      system: "You read appliance rating labels. Copy values exactly as printed; use null when a value is not visible. For air conditioners, ratedInputW is the COOLING rated input power in watts.",
      prompt: "Read this rating label. Return the cooling rated input power (W), rated current (A), voltage (V), cooling capacity as printed (e.g. '9000 Btu/h' or '2.64 kW'), and the model name.",
      images: [image],
      schema: LABEL_SCHEMA,
    });
    // Deterministic comparison: watts from the label, or V × A × typical power factor if only current is printed.
    let expectedW = answer.ratedInputW ?? null;
    let how = "";
    if (expectedW === null && answer.ratedCurrentA) {
      expectedW = round((answer.ratedVoltageV ?? 230) * answer.ratedCurrentA * 0.9, 0);
      how = " (estimated from rated current × voltage × 0.9 power factor)";
    }
    const differencePct = expectedW ? round(((measuredW - expectedW) / expectedW) * 100, 1) : null;
    const verdict = differencePct === null ? "unknown" : Math.abs(differencePct) <= 20 ? "match" : "mismatch";
    return {
      output: { label: { ...answer, notes: answer.notes + how }, measuredW, expectedW, differencePct, verdict },
      source: "gemini",
      model,
      at,
    };
  } catch (e) {
    return {
      output: { label: { found: false, ratedInputW: null, ratedCurrentA: null, ratedVoltageV: null, coolingCapacity: null, model: null, notes: "Could not read the photo." }, measuredW, expectedW: null, differencePct: null, verdict: "unknown" },
      source: "template",
      fallbackReason: `Gemini call failed: ${e instanceof Error ? e.message : String(e)}`,
      at,
    };
  }
}

// ---------------- plan ----------------

export interface Plan {
  action: string;
  why: string;
  windowId: string;
  metric: UseMetric;
  reductionPct: number;
  howToVerify: string;
  daysNeeded: number;
  risks: string;
  /** Information the agent still needs from the owner (e.g. the current temperature setting). */
  askOwner: string;
  /** A short message the owner could send to the people who actually use the appliance. A draft only: never sent by the agent. */
  messageDraft: string;
}

export interface PlanWithNumbers extends Plan {
  /** Recomputed by code from the chosen window/metric/reduction — the model's own numbers are not used. */
  estimate: SavingEstimate;
  /** The agent's first idea, when code said the meter could not prove it and the agent changed its mind. */
  firstIdea?: { action: string; reductionPct: number; codeSaid: string };
}

const METRICS: UseMetric[] = ["avgW", "minutes", "kwh"];

const PLAN_SCHEMA = {
  type: "object",
  properties: {
    action: { type: "string" },
    why: { type: "string" },
    windowId: { type: "string", enum: WINDOWS.map((w) => w.id) },
    metric: { type: "string", enum: METRICS },
    reductionPct: { type: "number" },
    howToVerify: { type: "string" },
    daysNeeded: { type: "integer" },
    risks: { type: "string" },
    askOwner: { type: "string" },
    messageDraft: { type: "string" },
  },
  required: ["action", "why", "windowId", "metric", "reductionPct", "howToVerify", "daysNeeded", "risks", "askOwner", "messageDraft"],
};

/**
 * Plan, then one round of feedback: if the plan's own cut is one this meter cannot prove, code tells Gemini why and
 * asks once for a different action. The revision is kept only if it passes the same checks and can be proven;
 * otherwise the first plan stands, with its honest "cannot prove".
 */
export async function plan(facts: Facts): Promise<StepResult<PlanWithNumbers>> {
  const first = await planOnce(facts);
  if (first.source !== "gemini" || !facts.allDays || first.output.daysNeeded !== 0) return first;
  const { action, reductionPct, windowId, metric } = first.output;
  const codeSaid = proofFor(facts.allDays.provable, windowId, metric, reductionPct)?.inWords ?? "This meter cannot prove it within four weeks.";
  const second = await planOnce(
    facts,
    `Your first idea was: "${action}" (about ${reductionPct}% less). Code checked it: ${codeSaid} The owner would never find out whether it worked. Change the ACTION, not just the number: for example a bigger temperature step that is still comfortable (never above 26 °C), or the whole day (windowId "all") instead of one part of it. Estimate the new cut from the size of the new action with the SAME rule of thumb as before. If no comfortable action can be proven, repeat the first idea.`,
  );
  if (second.source !== "gemini" || second.output.daysNeeded <= 0 || second.output.action === action) return first;
  return { ...second, trace: [...(first.trace ?? []), ...(second.trace ?? [])], output: { ...second.output, firstIdea: { action, reductionPct, codeSaid } } };
}

async function planOnce(facts: Facts, feedback = ""): Promise<StepResult<PlanWithNumbers>> {
  const tools = [
    {
      decl: {
        name: "get_window_averages",
        description: "Per time window: average appliance kWh and running hours per normal day, and the median use (average watts while in use, minutes, kWh).",
        parameters: { type: "object", properties: {} },
      },
      run: () => ({ windows: WINDOWS.map((w) => ({ id: w.id, label: w.label, perDay: facts.averages[w.id], perUse: facts.useMedians[w.id] })) }),
    },
    {
      decl: {
        name: "list_uses",
        description: "Every use of the appliance: local start/end, minutes, kWh, average watts while in use, outdoor °C and rain during it.",
        parameters: { type: "object", properties: {} },
      },
      run: () => ({ uses: facts.uses }),
    },
    {
      decl: {
        name: "estimate_saving",
        description:
          "Deterministic estimate of a change: per-use value before/after and what it is worth on the household's real tariff (whole bill before vs after, including band edges), and, when the meter has enough days, \"proof\": how many days of normal use the meter needs to prove a cut this size, or null if it cannot within four weeks (worked out by code from weeks rebuilt from the real days). Call it for every option you consider.",
        parameters: {
          type: "object",
          properties: {
            windowId: { type: "string", enum: WINDOWS.map((w) => w.id) },
            metric: {
              type: "string",
              enum: METRICS,
              description: "How the meter will check it: avgW = average power while in use (for a higher temperature setting), minutes = length of each use (for a timer), kwh = energy per use.",
            },
            reductionPct: { type: "number", description: "Expected reduction, percent (0–100). Be modest." },
          },
          required: ["windowId", "metric", "reductionPct"],
        },
      },
      run: (a: Record<string, unknown>) => {
        const est = estimateSaving(facts, String(a.windowId), toMetric(a.metric), Number(a.reductionPct));
        const proof = facts.allDays ? proofFor(facts.allDays.provable, String(a.windowId), toMetric(a.metric), Number(a.reductionPct)) : null;
        return proof ? { ...est, proof: { daysNeeded: proof.daysNeeded, inWords: proof.inWords } } : est;
      },
    },
    {
      decl: {
        name: "get_appliance_spec",
        description: "The maker's published specification for the owner's model (if known) and how the meter's running power compares with it.",
        parameters: { type: "object", properties: {} },
      },
      run: () => ({ spec: facts.applianceSpec ?? "not known" }),
    },
    {
      decl: {
        name: "get_bill",
        description: "The household's monthly bill on its tariff, average price per kWh, band rules, and how many kWh less would move the whole bill to a cheaper band.",
        parameters: { type: "object", properties: {} },
      },
      run: () => ({ household: facts.household, billing: facts.billing }),
    },
  ];
  const template = (): Plan => {
    const best = [...WINDOWS.filter((w) => w.id !== "all")].sort((a, b) => facts.averages[b.id].applianceKwh - facts.averages[a.id].applianceKwh)[0];
    // The template assumes a 10% cut for 2 °C warmer (an assumption, not fitted to the proof table),
    // then reads from the table how long a proof would take.
    const proof = facts.allDays ? proofFor(facts.allDays.provable, best.id, "avgW", 10) : null;
    return {
      action: `In ${best.label.toLowerCase()}, set the air conditioner 2 °C warmer than usual and use the fan with it.`,
      why: `${best.label} is when it uses the most energy on normal days.`,
      windowId: best.id,
      metric: "avgW",
      reductionPct: proof ? 10 : 15,
      howToVerify: `Each use in ${best.label.toLowerCase()} after the change is compared with normal uses at the same outdoor temperature (${USE_METRIC.avgW.label}).${proof ? ` ${proof.inWords}` : ""}`,
      daysNeeded: proof ? (proof.daysNeeded ?? 0) : 2,
      risks: "Hot or rainy days change aircon use on their own; one good day is not proof.",
      askOwner: "What temperature is the air conditioner usually set to?",
      messageDraft: `Hi all, the meter on our air conditioner shows it uses about ${facts.billing.applianceMonthKwh} kWh a month. Could we try setting it 2 °C warmer for a few days? The meter will show whether it makes a difference.`,
    };
  };
  const res = await withFallback(
    feedback ? { facts, feedback } : facts,
    () =>
      runAgent<Plan>({
        system: SYSTEM,
        prompt: `Owner's notes about their routine and limits: "${facts.household.notes || "none given"}".
Facts you already have (no need to fetch them again):
${JSON.stringify({ windows: WINDOWS.map((w) => ({ id: w.id, label: w.label, perDay: facts.averages[w.id], perUse: facts.useMedians[w.id] })), bill: facts.billing, tariff: facts.household.tariff, flatSenPerKwh: facts.household.flatSenPerKwh ?? null, applianceSpec: facts.applianceSpec })}
${feedback ? `${feedback}\n` : ""}Find the ONE change to how they use this appliance that is most likely to cut their bill without hurting their comfort.
${facts.allDays ? `The averages and per-use medians cover all ${facts.allDays.days} days of this meter (${facts.allDays.first} to ${facts.allDays.last}), not just the ${facts.allDays.publishedDays} published days. This app exists to prove a saving, so plan it like a power analysis: prefer an action big enough that its plausible cut can be proven within four weeks, as long as it stays comfortable. Estimate reductionPct from the size of the action with a rule of thumb you state as an assumption in "why" (for example "about N% less power for each °C warmer"), never from how easy it is to prove; if no comfortable action can be proven, propose the best one and say the meter cannot prove it. estimate_saving also returns "proof" for the cut you give it, worked out by code from weeks rebuilt from those days: daysNeeded (7, 14, 21 or 28 days of normal use, or null if even 28 days do not catch it at least 80% of the time) and inWords, the same in plain words. Set daysNeeded to exactly proof.daysNeeded for your chosen option, or to 0 if it is null; when it is 0, say in "howToVerify" that this meter cannot prove a cut this size within four weeks. Never promise a proof the meter cannot give. In "why", say it in plain words, following proof.inWords (if inWords says a size was not tested, do not write that it was); never write field names such as daysNeeded or inWords, and never say "certain" or "certainty".` : ""}
Requests are limited, so be efficient: in ONE turn, call estimate_saving for 2–3 different options at once (parallel calls), plus list_uses if you need individual uses and outdoor temperatures. Then decide.
Choose the metric that matches the change (avgW for a temperature setting, minutes for a timer). The action must really change what the meter checks: a timer only shortens uses if it is shorter than the typical use in that window (perUse.minutes); a temperature change must name the new setting. Pick a modest reductionPct. In "why", cite numbers the tools returned, and say in one sentence why this window rather than the other windows (with their kWh per day).
Money: only quote amounts exactly as estimate_saving returns them. If "payer" is "landlord", quote the range monthRmRange and say it is on the landlord's bill; never price this appliance at the owner's own room rate.
"action" must be ONE concrete instruction the owner can follow tomorrow, with exact settings or times (e.g. "Set 25 °C instead of 23 °C from 12:00 to 18:00"). If the owner's notes do not give what you need (such as the current temperature setting), use your best assumption in the action and ask for it in "askOwner"; otherwise leave "askOwner" empty.
If other people use the appliance (e.g. housemates in a shared room), write "messageDraft": a short, friendly message (3–4 sentences, plain English) the owner could send them, with one or two numbers from the facts and the proposed change. It is only a draft; the owner decides whether to send it. If "payer" is "landlord", the message must not say it lowers the housemates' own bills.`,
        tools,
        schema: PLAN_SCHEMA,
      }),
    template,
  );
  const p = res.output;
  const windowId = WINDOWS.some((w) => w.id === p.windowId) ? p.windowId : "all";
  const metric = toMetric(p.metric);
  const reductionPct = Math.max(5, Math.min(60, Number(p.reductionPct) || 15));
  // Provability check (code, not the model): the plan may not claim a proof the meter cannot give.
  // The size of the cut is the model's estimate of the action and is left alone; what is checked is
  // the number of days it says would prove it. The number guard cannot catch a false claim here,
  // because it is made of numbers that exist.
  const proof = facts.allDays ? proofFor(facts.allDays.provable, windowId, metric, reductionPct) : null;
  const claimed = Number(p.daysNeeded) || 0;
  // The plan's daysNeeded must agree with the table: at least the fewest days that catch the cut, or 0 for
  // "not within four weeks". Fewer days than the table needs is a false proof. When no length up to 28 days
  // works, any number but 0 is unbacked (longer tests were never tried); 0 when the table has an answer is wrong too.
  const falseClaim = proof ? (proof.daysNeeded === null ? claimed !== 0 : claimed === 0 || claimed < proof.daysNeeded) : false;
  if (res.source === "gemini" && facts.allDays && falseClaim) {
    const t = template();
    const tw = WINDOWS.some((w) => w.id === t.windowId) ? t.windowId : "all";
    const said = claimed === 0 ? "the meter cannot prove" : `${claimed} days would prove`;
    const reason = `Provability check rejected Gemini's plan: it says ${said} a ${reductionPct}% cut in ${windowId} ${metric}, but the table built from all ${facts.allDays.days} days says otherwise. ${proof!.inWords}`;
    return {
      ...res,
      source: "template-guard",
      rejected: res.output,
      fallbackReason: reason,
      output: { ...t, windowId: tw, metric: t.metric, estimate: estimateSaving(facts, tw, t.metric, t.reductionPct) },
    };
  }
  return { ...res, output: { ...p, windowId, metric, reductionPct, estimate: estimateSaving(facts, windowId, metric, reductionPct) } };
}

function toMetric(v: unknown): UseMetric {
  return v === "minutes" || v === "kwh" ? v : "avgW";
}

// ---------------- explain ----------------

export interface Explanation {
  headline: string;
  perUse: { use: string; explanation: string }[];
  nextStep: string;
}

const EXPLAIN_SCHEMA = {
  type: "object",
  properties: {
    headline: { type: "string" },
    perUse: { type: "array", items: { type: "object", properties: { use: { type: "string" }, explanation: { type: "string" } }, required: ["use", "explanation"] } },
    nextStep: { type: "string" },
  },
  required: ["headline", "perUse", "nextStep"],
};

const fmtUse = (t: number) => new Date(t + 8 * 3_600_000).toISOString().slice(0, 16).replace("T", " ");

export function explain(facts: Facts, planText: string, r: UseResult, daily: MvResult | null): Promise<StepResult<Explanation>> {
  const after = r.rows.filter((x) => x.side === "after").map((x) => ({ use: fmtUse(x.start), minutes: x.minutes, kwh: x.kwh, avgW: x.avgW, tempC: x.tempC, rainMm: x.rainMm, adjusted: x.adjusted, lowerThanNormal: x.lower }));
  const context = {
    plan: planText,
    window: r.plan.windowLabel,
    metric: r.plan.metricLabel,
    verdict: r.overall,
    medianBefore: r.medianBefore,
    medianAfter: r.medianAfter,
    changePct: r.changePct,
    p: r.test?.p ?? null,
    weatherAdjusted: r.weatherAdjusted,
    weatherModel: r.weatherModel,
    usesAfter: after,
    dailyTotals: daily ? { baselineMean: daily.baseline.mean, reportingMean: daily.reporting.mean, days: daily.reporting.days.map((d) => ({ day: d.day, value: d.value })) } : null,
    notes: r.notes,
  };
  return withFallback(
    context,
    () =>
      runAgent<Explanation>({
        system: SYSTEM,
        prompt: `The owner made this change: "${planText}". Here is the per-use verification (computed by code — do not change the verdict), with outdoor weather:
${JSON.stringify(context)}
Write a one-line honest headline that states the verdict, one short explanation per use after the change (cite its numbers, temperature or rain if relevant, and whether it was lower than normal), and one next step. If it did not work, say so plainly.`,
        schema: EXPLAIN_SCHEMA,
      }),
    () => ({
      headline:
        r.overall === "verified"
          ? `Verified: ${r.plan.metricLabel} is ${Math.abs(r.changePct ?? 0)}% lower after the change (p = ${r.test?.p}).`
          : r.overall === "likely"
            ? `Likely: ${Math.abs(r.changePct ?? 0)}% lower so far, but not yet proven (p = ${r.test?.p}).`
            : r.overall === "waiting"
              ? "Waiting for more uses after the change."
              : r.overall === "inconclusive"
                ? "Not enough normal uses yet to judge."
                : `Not verified: uses after the change are not clearly lower${r.changePct !== null ? ` (${r.changePct}%)` : ""}.`,
      perUse: after.map((u) => ({
        use: u.use,
        explanation: `${u.minutes} min, ${u.kwh} kWh, ${u.avgW} W on average${u.tempC !== null ? ` at ${u.tempC} °C outside` : ""}: ${u.lowerThanNormal ? "lower than a normal use" : "not lower than a normal use"}.`,
      })),
      nextStep: r.overall === "verified" ? "Keep the habit; the agent keeps checking." : "Keep the change for another day so the meter can tell.",
    }),
  );
}
