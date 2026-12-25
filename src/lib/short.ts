// One short, plain sentence for a verdict. Written by code from the check itself, never cut out of a longer text, so that
// it cannot say more than the check does. The full evidence stays one tap away ("Show the numbers").

import type { TryResult } from "./agent/tryAgent";
import type { ClaimResult } from "./claims";

export const firstSentence = (s: string) => s.match(/^.*?[.!?](?=\s|$)/)?.[0] ?? s;

export function shortAnswer(c: Pick<ClaimResult, "id" | "claim" | "verdict" | "evidence">): string {
  if (c.id === "change" || c.id === "change-other") {
    if (c.verdict === "too_early") return c.evidence.startsWith("There are no readings") ? "There are no readings on both sides of that date." : "It needs a week of readings before that date and a week after.";
    if (c.id === "change-other") {
      if (c.claim.startsWith("The new temperature setting")) return "This test cannot judge a temperature setting.";
      if (c.claim.includes("made it run less")) return "People run it longer some weeks than others, so this meter cannot say.";
      // "It uses 25% less electricity": the power is known, the total is not. Say the known part first.
      const out = c.evidence.match(/rule out a cut of (\d+)% or more/)?.[1];
      return out ? `While it runs, its power did not drop by ${out}% or more. A bill also depends on running time.` : "A bill also depends on how long people run it, so this meter cannot say.";
    }
    const pct = c.claim.match(/by (\d+)%/)?.[1];
    if (c.verdict === "true") {
      const less = c.evidence.match(/drew ([\d.]+)% less power/)?.[1];
      return less ? `While running it drew ${less}% less power, and that almost never happens by itself.` : firstSentence(c.evidence);
    }
    if (c.verdict === "false") return pct ? `While it runs, its power did not drop by ${pct}%.` : firstSentence(c.evidence);
    if (c.evidence.includes("did not draw a steady power")) return "Its power is not steady, so this test cannot judge it.";
    return "The power it draws did not clearly change.";
  }
  const share = c.evidence.match(/(\d+)% of its energy (?:falls|is used) between (\d\d:\d\d) and (\d\d:\d\d)/);
  if (share) {
    const line = `${share[1]}% of its energy is used between ${share[2]} and ${share[3]}`;
    if (c.verdict !== "not_proven") return `${line}.`;
    if (c.evidence.includes("no full readings yet")) return "Some hours of the day have no readings yet.";
    return Number(share[1]) >= 45 && Number(share[1]) <= 55 ? `${line}: too close to call.` : "There are too few readings to say.";
  }
  if (/inverter/i.test(c.claim)) return c.verdict === "unlikely" || c.verdict === "false" ? "Its power hardly varies while it runs." : c.verdict === "not_proven" ? "The readings do not settle it." : "Its power varies a lot while it runs.";
  if (/hotter/i.test(c.claim)) return c.verdict === "likely" || c.verdict === "true" ? "Its uses run longer on hotter days." : "The readings do not show it.";
  return firstSentence(c.evidence);
}

/**
 * Is this the visitor's own claim about a change, asked of the sample? Nothing was changed on that meter, so a true claim
 * ("my new air conditioner uses 25% less") would get the same "False" as a made-up one. It gets no verdict then.
 * "Too early" stays: that is about the dates, and it holds for any machine. So do the answers about a timer or a temperature
 * setting: this test cannot judge those on any meter.
 */
export function notTheirs(r: Pick<TryResult, "check" | "verdict">, sample: boolean, madeUp: boolean): boolean {
  const aboutTheChange = r.check?.id === "change" || (r.check?.id === "change-other" && r.check.claim.includes("cut the bill or the total"));
  return sample && !madeUp && aboutTheChange && r.verdict !== "too_early";
}

/** What is said instead of a verdict. */
export const CANT_JUDGE = "Can't judge yours";
export const CANT_JUDGE_WHY = "Nothing was changed on this sample meter, so it cannot test your change.";

/** The one sentence shown under the verdict on /try. */
export function oneLine(r: Pick<TryResult, "needsDate" | "check" | "info" | "answer" | "question">): string {
  if (r.needsDate) return "Which day did it change?";
  if (r.check) return shortAnswer(r.check);
  if (r.info?.startsWith("Nobody measured that device")) return "No meter has tested yours. A UK consumer group tested eight plug-in savers and found no evidence they worked.";
  if (r.info) return firstSentence(r.info);
  if (r.answer) return firstSentence(r.answer.explanation);
  return r.question ? "I could not read this one. Try a date and a size." : "No answer this time.";
}
