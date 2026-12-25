// Checks on the words Gemini writes, and plain names for what it did. No server code here: the page uses it too, to show
// who did what in a run (components/AiSteps.tsx).

import type { ToolCallTrace } from "./gemini";
import type { TryResult } from "./tryAgent";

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

/**
 * "A 10% cut would have shown clearly" is about how often the test finds such a cut, which is another figure (a 10% cut
 * is found about half the time in 14 days). The check only says which cuts these readings rule out.
 */
export function saysWouldShow(text: string): boolean {
  return /\bwould (have )?((clearly|definitely|easily|certainly|surely) )?(show(n|ed)?( up)?|be(en)? (\w+ )?(visible|seen|clear|obvious|noticeable|detected)|appear(ed)?)\b/i.test(text);
}

/** "You can save more than 30% by running it an hour less": a promise no test here has measured, even when every number in it is known. */
export function promisesSaving(text: string): boolean {
  return /\b(can|could|will|would|should|to|by)\b[^.]{0,60}\b(sav(e|es|ing|ings)|cut|cuts|lower|lowers|reduce|reduces|improve|improves)\b|\bproven way\b/i.test(text);
}

/** Advice to move the use to another hour or to solar power: no check here says that it would save anything. */
export const GENERIC_ADVICE = /\b(solar|off-?peak|peak|tariffs?|shift(ing)?|rates?)\b/i;

/** What each test asks, for people. */
export const TEST_WORDS: Record<string, string> = {
  check_change: "Did it change after a date?",
  check_time_share: "How much of its use falls between two hours?",
  check_night_only: "Does it only run at night?",
  check_inverter: "Does its power vary like an inverter's?",
  check_hotter: "Does it run longer on hotter days?",
  days_to_prove: "How many days would a proof take?",
};

const ABOUT: Record<string, string> = { power: "about its power", running_time: "about its running time", bill_or_total: "about the bill", thermostat_setting: "about a temperature setting" };

/** The blanks Gemini filled in, in plain words. */
export function filledIn(args: Record<string, unknown>): string[] {
  const out: string[] = [];
  if (typeof args.at === "string") {
    const [day, time] = args.at.split(" ");
    const d = new Date(`${day}T00:00:00Z`);
    out.push(Number.isNaN(d.getTime()) ? args.at : `${d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}${time && time !== "00:00" ? `, ${time}` : ""}`);
  }
  const pct = args.claimedPct ?? args.cutPct;
  if (pct !== undefined) out.push(`${pct}%`);
  if (args.fromHour !== undefined && args.toHour !== undefined) out.push(`${args.fromHour}:00 to ${args.toHour}:00`);
  if (typeof args.kind === "string") out.push(`“${args.kind}”`);
  if (typeof args.about === "string" && ABOUT[args.about]) out.push(ABOUT[args.about]);
  return out;
}

/** The test the AI picked, in a few words: for a change, the two sides that were compared. */
export function testPicked(r: Pick<TryResult, "answer" | "trace">): string | undefined {
  const name = r.answer?.basedOn;
  if (!name || !TEST_WORDS[name]) return undefined;
  const at = name === "check_change" && [...(r.trace ?? [])].reverse().find((t) => t.name === name)?.args.at;
  const day = typeof at === "string" ? filledIn({ at })[0]?.replace(/ \d{4}(,.*)?$/, "") : "";
  return day ? `before and after ${day}.` : TEST_WORDS[name];
}

/** Why code replaced the AI's advice, in the order in which runTryAgent checks it. Null when it was kept. */
export function whyReplaced(r: Pick<TryResult, "answer" | "check" | "nextStepWas" | "trace">): string | null {
  const was = r.nextStepWas;
  if (!was || !r.answer || r.answer.basedOn === "days_to_prove") return null;
  const change = r.answer.basedOn === "check_change";
  if (change && r.check?.verdict !== "true" && saysNoEffect(was)) {
    const size = r.check?.evidence.match(/rule out a cut of (\d+)% or more/)?.[1];
    return `It says the change did nothing. The meter ${size ? `only rules out a cut of ${size}% or more` : "cannot show that"}.`;
  }
  if (change && r.check?.verdict === "false" && promisesSaving(was)) return "It talks about a saving that no test here has measured.";
  if (r.answer.basedOn.startsWith("check_time") && GENERIC_ADVICE.test(was)) return "General advice. No test here says that it would save anything.";
  if (unbackedDays(was, r.trace ?? [])) return "It names a number of days that no test had given.";
  if (change && r.check?.id === "change-other") return "For hours or the bill no short test settles it, so code gives a fixed answer.";
  if (change && /\bbills?\b/i.test(was)) return "It sends people back to the bill, which cannot settle it.";
  return "It used a number that no test had given.";
}
