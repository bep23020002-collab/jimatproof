import fs from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import AskAI, { EXAMPLES } from "@/components/AskAI";
import Home from "@/components/Home";
import HowItWorks from "@/components/HowItWorks";
import TryIt from "@/components/TryIt";
import { withoutGemini } from "@/lib/agent/tryAgent";
import { loadEarlier } from "@/lib/earlier";
import { notTheirs, oneLine } from "@/lib/short";
import { loadRecorded } from "@/lib/tryStore";
import game from "../data/seller-game.json";
import everyday from "./fixtures/everyday-claims.json";

// The user's rule for the two public pages: little to read. What is inside a closed "Details" does not count.
/** The words a visitor sees before opening anything. */
function seen(html: string): string[] {
  let h = html;
  for (let last = ""; last !== h; ) {
    last = h;
    h = h.replace(/<details(?![^>]*\sopen)[^>]*>((?:(?!<details)[\s\S])*?)<\/details>/g, (_, body: string) => body.match(/<summary[^>]*>[\s\S]*?<\/summary>/)?.[0] ?? " ");
  }
  return h.replace(/<[^>]+>/g, " ").split(/\s+/).filter((w) => /[A-Za-z0-9]/.test(w));
}

const e = loadEarlier()!;
const week = e.audit.totals.rows.find((r) => r.days === 7)!;
const home = renderToStaticMarkup(createElement(Home, { game }));
const how = (aiOn: boolean) => renderToStaticMarkup(createElement(HowItWorks, { days: e.days.total, week: { comparisons: week.comparisons, total: week.plainFalse, jimatproof: week.checkerFalse }, aiOn }));

describe("few words on screen", () => {
  it("the front page stays under 60 words, wheels and hidden labels included", () => {
    expect(seen(home).length).toBeLessThanOrEqual(60);
  });
  // The examples and who does what are open on purpose: without them a visitor does not see that an AI is at work.
  it.each([true, false])("/try stays at 56 words or fewer before the first question (AI on: %s)", (aiOn) => {
    const page = renderToStaticMarkup(createElement(TryIt, { aiOn } as never));
    const box = renderToStaticMarkup(createElement(AskAI, { input: {} as never, sample: true, aiOn }));
    expect(seen(page).length + seen(box).length).toBeLessThanOrEqual(56);
  });
  it("what is drawn, what is real and whose machine it is stay visible", () => {
    const text = seen(home).join(" ");
    // The caption says what is drawn and what is real; the bill in the picture says whose electricity it is.
    expect(text).toContain("AI-drawn scene, real meter readings.");
    expect(text).toContain("One air conditioner");
    // Without this nobody knows why a plug is for sale: the title and the tag on it say what it claims to be.
    expect(text).toContain("This “power-saving” plug does nothing.");
    expect(text).toContain("SAVES 30%");
    expect(seen(renderToStaticMarkup(createElement(TryIt, { aiOn: false } as never))).join(" ")).toContain("one sample air conditioner, not yours");
    expect(renderToStaticMarkup(createElement(AskAI, { input: {} as never, sample: true, aiOn: false }))).toContain("Live AI is off here");
  });
  it("the button on /try checks the sentence its box shows, and the examples are open", () => {
    const box = renderToStaticMarkup(createElement(AskAI, { input: {} as never, sample: true, aiOn: false }));
    expect(box).toContain(`placeholder="${EXAMPLES[0].q}"`);
    expect(box).not.toMatch(/<button[^>]*disabled/);
    expect(seen(box).join(" ")).toContain(EXAMPLES[0].label);
    expect(seen(renderToStaticMarkup(createElement(TryIt, { aiOn: false } as never))).join(" ")).toContain("AI picks the test. Code decides.");
  });
  it("the limits that left the front page are open on /details", () => {
    const text = seen(how(false)).join(" ");
    for (const s of ["it has not judged a real saving yet. No change to this air conditioner is on record.", "Live AI is off here. Examples show its recorded answers.", "6 of 16 looked like savings", "0 of 16 fooled JimatProof", "Week against week, overlapping. No change on record in 29 days."]) expect(text).toContain(s);
    expect(text).toContain("The plug, its “saves 30%”, the customer, her room and the RM200 are made up.");
    // The game is arranged, and it says so (what it says is tested in hands.test.ts).
    for (const x of ["The clue on each slip is real too, but rough", "The hands are arranged", "the first cannot sell, every later one holds a sale", "It compares the power drawn in each use"]) expect(text).toContain(x);
  });
  it("each step of who does what is 12 words or fewer", () => {
    const steps = how(true).match(/<ol class="flow">[\s\S]*?<\/ol>/)![0].match(/<li>[\s\S]*?<\/li>/g)!;
    expect(steps).toHaveLength(3);
    for (const s of steps) expect(seen(s).length).toBeLessThanOrEqual(12);
  });
});

describe("the one sentence under a verdict", () => {
  const f = JSON.parse(fs.readFileSync("data/earlier-readings-summary.json", "utf8"));
  const long = { changes: f.changes, provable: f.provable, record: f.record, days: f.days, timeSeen: f.audit.seenByMetric.minutes };
  const day = Date.parse("2026-12-20T10:00:00+08:00");
  const input = { ...f.record, uses: [{ start: day, end: day + 3_600_000, day: "2026-12-20", minutes: 60, onMinutes: 60, runs: 1, kwh: 0.88, avgW: 880, stepW: 879 }] };
  const say = (q: string) => oneLine(withoutGemini(input as never, q, "x", long as never));
  it("every example on the page has a recorded answer, with one short sentence", () => {
    const rec = loadRecorded();
    for (const x of EXAMPLES) {
      const r = rec.find((k) => k.question === x.q)!.result;
      expect(r.verdict).toBeTruthy();
      expect(oneLine(r).split(" ").length).toBeLessThanOrEqual(20);
    }
  });
  it("stays short for everyday sentences", () => {
    for (const [q] of everyday.claims as [string, string][]) expect(say(q).split(" ").length).toBeLessThanOrEqual(20);
  });
  it("False is about the power it draws, never about the bill", () => {
    expect(say("The seller says this plug I fitted on 14 Dec saves 30% electricity.")).toBe("While it runs, its power did not drop by 30%.");
    expect(say("My landlord says a timer I set on 5 Dec cut the bill by 40%.")).toMatch(/cannot say/);
    expect(say("The bill fell 20% since 5 Dec.")).toMatch(/^While it runs, its power did not drop by \d+% or more\. A bill also depends on running time\.$/);
    expect(say("I set 25 degrees on 5 Dec and saved 20%")).toBe("This test cannot judge a temperature setting.");
    expect(say("since 20 Dec this plug cuts power 30%")).toMatch(/needs a week/);
  });
  it("a device nobody measured gets no verdict word", () => {
    expect(say("This plug saves 30%")).toMatch(/^No meter has tested yours/);
  });
});

describe("a visitor's own claim about a change, asked of the sample", () => {
  const r = (verdict: string, id = "change", claim = "") => ({ verdict, check: { id, claim } }) as never;
  // A strict reviewer typed "I replaced my old aircon with a new one on 12 Dec and it uses 25% less power" and got "False".
  it("gets no verdict, true or false: nothing was changed on that meter", () => {
    for (const v of ["false", "true", "likely", "not_proven"]) expect(notTheirs(r(v), true, false)).toBe(true);
  });
  // "I cleaned the filter on 10 Dec and it uses 25% less electricity" is read as a total, and must not get "Not proven" either.
  it("treats less electricity and a lower bill the same way, but keeps the answer about a timer", () => {
    expect(notTheirs(r("not_proven", "change-other", "The change made on 10 Dec cut the bill or the total electricity by 25%."), true, false)).toBe(true);
    expect(notTheirs(r("not_proven", "change-other", "The change made on 5 Dec made it run less by 40%."), true, false)).toBe(false);
  });
  it("still says too early when the dates are too short", () => expect(notTheirs(r("too_early"), true, false)).toBe(false));
  it("leaves the made-up examples, the visitor's own file and claims about hours alone", () => {
    expect(notTheirs(r("false"), true, true)).toBe(false);
    expect(notTheirs(r("false"), false, false)).toBe(false);
    expect(notTheirs(r("false", "share-only-23-8"), true, false)).toBe(false);
  });
});
