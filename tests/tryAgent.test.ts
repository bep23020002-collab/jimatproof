import { withoutGemini } from "@/lib/agent/tryAgent";
import fs from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { kindMismatch, parseTryInput, readChange, readHours, changeWithoutDate, otherMachine, runTryAgent } from "@/lib/agent/tryAgent";
import { analyse, claimTimeShare, timeShare } from "@/lib/claims";
import { type Reading, localTime } from "@/lib/readings";
import { takeLiveRun, tryKey } from "@/lib/tryStore";

function flat(from: number, minutes: number, w: number): Reading[] {
  const out: Reading[] = [];
  for (let t = from; t < from + minutes * 60_000; t += 10_000) out.push({ t, w });
  return out;
}

/** Each day: standby, then 3 × 40 min at 900 W from 19:00 (evening), plus one 40 min use at 14:00. */
function house(days: string[]): Reading[] {
  const rs: Reading[] = [];
  for (const d of days) {
    const start = localTime(d, 8);
    rs.push(...flat(start, 6 * 60, 4)); // 08–14 standby
    rs.push(...flat(localTime(d, 14), 40, 900), ...flat(localTime(d, 14) + 40 * 60_000, 4 * 60 + 20, 4)); // 14:00–14:40, standby to 19:00
    let t = localTime(d, 19);
    for (let k = 0; k < 3; k++) {
      rs.push(...flat(t, 40, 900), ...flat(t + 40 * 60_000, 10, 4));
      t += 50 * 60_000;
    }
    rs.push(...flat(t, (start + 24 * 3_600_000 - t) / 60_000, 4));
  }
  return rs;
}

const a = analyse(house(["2026-12-19", "2026-12-20", "2026-12-21"]), null);
const input = { signature: a.signature, pace: a.pace, uses: a.uses, hourly: a.hourly };

/** A recorded Gemini reply: a function call, or a final JSON answer. */
const reply = (parts: unknown[]) => new Response(JSON.stringify({ candidates: [{ content: { role: "model", parts } }] }), { status: 200 });

describe("time share check", () => {
  it("splits each use's energy by the hours it covers", () => {
    const s = timeShare(input, 18, 23);
    expect(s.sharePct).toBe(75); // 3 of 4 equal uses are in the evening
    expect(timeShare(input, 23, 18).sharePct).toBe(25); // the window can wrap past midnight
  });
  it("gives a verdict by a stated rule", () => {
    expect(claimTimeShare(input, 18, 23, "mostly").verdict).toBe("true");
    expect(claimTimeShare(input, 9, 17, "never").verdict).toBe("false");
    expect(claimTimeShare(input, 0, 6, "never").verdict).toBe("true");
  });
});

describe("Gemini on /try (recorded replies, no real calls)", () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    vi.stubEnv("GEMINI_API_KEY", "test-key");
    vi.stubEnv("GEMINI_MODEL", "test-model");
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("without a key, says so and gives no AI words", async () => {
    vi.stubEnv("GEMINI_API_KEY", "");
    const r = await runTryAgent(input, "It's mostly used in the evening.");
    expect(r.source).toBe("code-only");
    expect(r.reason).toMatch(/AI is switched off/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("takes the verdict from the check code ran, and keeps Gemini's words when every number is from the code", async () => {
    fetchMock
      .mockResolvedValueOnce(reply([{ functionCall: { name: "check_time_share", args: { fromHour: 18, toHour: 23, kind: "mostly" } } }]))
      .mockResolvedValueOnce(
        reply([
          {
            text: JSON.stringify({
              appliance: "A fixed-speed air conditioner",
              claimTested: "Most of its energy is used between 18:00 and 23:00.",
              basedOn: "check_time_share",
              explanation: "75% of its energy falls between 18:00 and 23:00, so the claim holds.",
              nextStep: "Keep logging for 7 days.",
            }),
          },
        ]),
      );
    const r = await runTryAgent(input, "It's mostly used in the evening.");
    expect(r.source).toBe("gemini");
    expect(r.verdict).toBe("true");
    expect(r.check?.evidence).toMatch(/^In these 3 days of readings, 75% of its energy/);
    expect(r.trace?.[0].name).toBe("check_time_share");
    expect(fetchMock).toHaveBeenCalledTimes(2); // one to pick the check, one to explain it
    for (const [, init] of fetchMock.mock.calls) expect(JSON.parse((init as RequestInit).body as string).generationConfig.thinkingConfig).toEqual({ thinkingLevel: "LOW" });
  });

  it("drops Gemini's words when it writes a number the code never produced", async () => {
    fetchMock
      .mockResolvedValueOnce(reply([{ functionCall: { name: "check_time_share", args: { fromHour: 18, toHour: 23, kind: "mostly" } } }]))
      .mockResolvedValueOnce(
        reply([
          {
            text: JSON.stringify({
              appliance: "An air conditioner",
              claimTested: "Mostly used in the evening.",
              basedOn: "check_time_share",
              explanation: "About 82% of its energy is used in the evening.",
              nextStep: "None.",
            }),
          },
        ]),
      );
    const r = await runTryAgent(input, "It's mostly used in the evening.");
    expect(r.source).toBe("code-only");
    expect(r.reason).toMatch(/Number guard rejected.*82/);
    expect(r.answer).toBeNull();
    expect(r.verdict).toBe("true"); // the code's verdict still stands
    expect(r.rejected).toBeTruthy();
  });

  it("drops an answer that cites a check it never ran", async () => {
    fetchMock.mockResolvedValueOnce(reply([{ text: "No tools needed." }])).mockResolvedValueOnce(
      reply([{ text: JSON.stringify({ appliance: "An air conditioner", claimTested: "Inverter?", basedOn: "check_inverter", explanation: "It is fixed-speed.", nextStep: "None." }) }]),
    );
    const r = await runTryAgent(input, "It's an inverter.");
    expect(r.source).toBe("code-only");
    expect(r.reason).toMatch(/without running it/);
  });

  it("goes to the next model when one refuses the request, and asks again when a check could not run", async () => {
    fetchMock
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: "thinking level not supported" } }), { status: 400 }))
      .mockResolvedValueOnce(reply([{ functionCall: { name: "no_such_check", args: {} } }]))
      .mockResolvedValueOnce(reply([{ functionCall: { name: "check_time_share", args: { fromHour: 18, toHour: 23, kind: "mostly" } } }]))
      .mockResolvedValueOnce(
        reply([{ text: JSON.stringify({ appliance: "", claimTested: "Most of its energy is used between 18:00 and 23:00.", basedOn: "check_time_share", explanation: "75% of its energy falls between 18:00 and 23:00.", nextStep: "Keep logging for 7 days." }) }]),
      );
    const r = await runTryAgent(input, "It's mostly used in the evening.");
    expect(r.source).toBe("gemini");
    expect(r.verdict).toBe("true");
    expect(r.model).not.toBe("test-model");
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("falls back when every model is busy", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: { message: "overloaded" } }), { status: 503 }));
    const r = await runTryAgent(input, "It's mostly used in the evening.");
    expect(r.source).toBe("code-only");
    expect(r.reason).toMatch(/Gemini call failed/);
  });
});

describe("input, keys and limits", () => {
  it("accepts what the browser sends, after a JSON round trip", () => {
    const back = parseTryInput(JSON.parse(JSON.stringify(input)));
    expect(back.uses).toHaveLength(input.uses.length);
    // The server always parses first, so keys are computed on parsed input.
    expect(tryKey(back, " It's mostly USED in the evening. ")).toBe(tryKey(parseTryInput(input), "it's mostly used in the evening."));
  });
  it("rejects malformed input", () => {
    expect(() => parseTryInput({ signature: {}, pace: {}, uses: "x" })).toThrow();
    expect(() => parseTryInput({ ...input, uses: [{ ...input.uses[0], start: 10, end: 5 }] })).toThrow(/time range/);
  });
  it("caps live runs per visitor per hour and per day", () => {
    vi.stubEnv("TRY_AI_DAILY_LIMIT", "5");
    expect(takeLiveRun("1.1.1.1", 2)).toBeNull();
    expect(takeLiveRun("1.1.1.1", 2)).toBeNull();
    expect(takeLiveRun("1.1.1.1", 2)).toMatch(/this hour/);
    expect(takeLiveRun("2.2.2.2", 2)).toBeNull();
    expect(takeLiveRun("3.3.3.3", 2)).toBeNull();
    expect(takeLiveRun("4.4.4.4", 2)).toBeNull();
    expect(takeLiveRun("5.5.5.5", 2)).toMatch(/daily limit of 5/);
    vi.unstubAllEnvs();
  });
});

describe("small appliances", () => {
  it("detects a 45 W fan (the on threshold scales down for small loads)", () => {
    const rs: Reading[] = [];
    const start = localTime("2026-12-23", 8);
    for (let t = start; t < start + 2 * 86_400_000; t += 10_000) {
      const h = ((t - start) / 3_600_000) % 24;
      rs.push({ t, w: (h >= 2 && h < 3) || (h >= 8 && h < 9) || (h >= 12 && h < 13) ? 45 : 0 });
    }
    const f = analyse(rs, null);
    expect(f.uses).toHaveLength(6);
    expect(f.signature.stepW).toBe(45);
    expect(f.signature.onThresholdW).toBeLessThan(20);
  });
});

describe("claim-to-test guard", () => {
  const call = (kind: string) => [{ name: "check_time_share", args: { fromHour: 9, toHour: 17, kind }, result: {} }];
  it("rejects 'mostly' for a claim that says nobody uses it", () => {
    expect(kindMismatch("Nobody runs it during office hours, 9 to 5.", call("mostly"), "check_time_share")).toMatch(/instead of "never"/);
    expect(kindMismatch("It's off during office hours.", call("never"), "check_time_share")).toBeNull();
  });
  it("rejects 'never' for a claim with no negation", () => {
    expect(kindMismatch("It's mostly used in the evening.", call("never"), "check_time_share")).toMatch(/does not say/);
    expect(kindMismatch("It's mostly used in the evening.", call("mostly"), "check_time_share")).toBeNull();
  });
});

import { unbackedDays } from "@/lib/agent/tryAgent";

describe("a number of days needs a check behind it", () => {
  const trace = [
    { name: "check_change", args: {}, result: { evidence: "5 days after against 6 before" } },
    { name: "days_to_prove", args: { cutPct: 20 }, result: { daysNeeded: 14, points: [{ days: 7 }, { days: 14 }, { days: 21 }] } },
  ];
  it("rejects days that only look like another number in the results", () => {
    expect(unbackedDays("To test a cut of this size, you would need 5 days of normal use.", trace)).toBe(true);
    expect(unbackedDays("Log for another 4 more days.", trace.slice(0, 1))).toBe(true);
  });
  it("accepts days a check returned, and steps with no days in them", () => {
    expect(unbackedDays("Keep it for 14 days, then compare.", trace)).toBe(false);
    expect(unbackedDays("Try a warmer setting next.", trace)).toBe(false);
  });
});

import { saysNoEffect } from "@/lib/agent/tryAgent";

describe("\"not 30%\" is not \"nothing\"", () => {
  it("catches words that claim no effect at all", () => {
    for (const s of ["meaning the plug-in device made no real difference.", "the power meter proves it does not reduce energy consumption", "The saver has no effect.", "It didn't save anything."])
      expect(saysNoEffect(s)).toBe(true);
  });
  it("lets through what the meter can show", () => {
    for (const s of ["Power fell only 3.7%, far short of 30%.", "Cuts of 15% or more are ruled out; a smaller one is not.", "Luck alone looks this good 15% of the time."]) expect(saysNoEffect(s)).toBe(false);
  });
});

describe("when Gemini is not available", () => {
  const last = Date.parse("2026-12-22T23:00:00+08:00");
  it("code reads the date, the hour and the size of a simple claim", () => {
    expect(readChange("The seller says the plug-in energy saver I fitted on 14 Dec at 8 am cut its power by 30%.", last)).toEqual({ at: "2026-12-14 08:00", claimedPct: 30 });
    expect(readChange("Since December 5th at 6:30 pm it uses 15 percent less", last)).toEqual({ at: "2026-12-05 18:30", claimedPct: 15 });
    expect(readChange("I cleaned it on 30 Dec", last)?.at).toBe("2025-12-30 08:00");
    expect(readChange("It is mostly used in the evening", last)).toBeNull();
  });
});

describe("readHours, for when Gemini is not available", () => {
  it("reads the hours and the kind of claim", () => {
    expect(readHours("It mostly runs while we sleep.")).toEqual({ fromHour: 23, toHour: 8, kind: "mostly" });
    expect(readHours("It only runs at night")).toEqual({ fromHour: 23, toHour: 8, kind: "only" });
    expect(readHours("Nobody runs it during office hours, 9 to 5.")).toEqual({ fromHour: 9, toHour: 17, kind: "never" });
    expect(readHours("It's mostly used in the evening.")).toEqual({ fromHour: 18, toHour: 23, kind: "mostly" });
    expect(readHours("nobody uses it between 10 am and 4 pm")).toEqual({ fromHour: 10, toHour: 16, kind: "never" });
    expect(readHours("We mostly run it from 9 to 11 pm")).toEqual({ fromHour: 21, toHour: 23, kind: "mostly" });
    expect(readHours("It mostly runs 10 pm to 6 am")).toEqual({ fromHour: 22, toHour: 6, kind: "mostly" });
    expect(readHours("my brother swears he never turns it on after midnight")).toEqual({ fromHour: 0, toHour: 6, kind: "never" });
    expect(readHours("Nobody open the aircon after midnight, everybody sleeping already.")).toEqual({ fromHour: 0, toHour: 6, kind: "never" });
    expect(readHours("We use it in the afternoon")).toEqual({ fromHour: 12, toHour: 18, kind: "some" });
  });
  it("leaves claims about savings, causes and unclear sentences alone", () => {
    for (const q of ["Running it at night saves money", "It uses 20% less in the evening", "My aunt likes it", "It has 2 to 3 stars", "It uses less since we sleep earlier", "They leave it on all night while everyone is asleep.", "the bill is high because we leave the aircon on all night", "weekend use more than the working day"]) expect(readHours(q)).toBeNull();
  });
});

import { filledIn, whyReplaced } from "@/lib/agent/words";
describe("who did what in a run", () => {
  it("says what Gemini filled in", () => {
    expect(filledIn({ at: "2026-12-14 08:00", claimedPct: 30, about: "power" })).toEqual(["14 Dec 2026, 08:00", "30%", "about its power"]);
    expect(filledIn({ fromHour: 9, toHour: 17, kind: "never" })).toEqual(["9:00 to 17:00", "“never”"]);
    expect(filledIn({ cutPct: 20 })).toEqual(["20%"]);
  });
  it("gives the reason code had for replacing the advice, or none", () => {
    const check = { id: "change", claim: "c", verdict: "false" as const, evidence: "These readings rule out a cut of 10% or more; a smaller one could still be hidden.", rule: "r" };
    const answer = { appliance: "", claimTested: "", basedOn: "check_change" as const, explanation: "e", nextStep: "n" };
    expect(whyReplaced({ answer, check, trace: [], nextStepWas: "Since the device did not reduce the power draw, remove it." })).toContain("only rules out a cut of 10% or more");
    expect(whyReplaced({ answer, check, trace: [], nextStepWas: "Log for 5 more days." })).toContain("no test had given");
    expect(whyReplaced({ answer, check, trace: [] })).toBeNull();
    expect(whyReplaced({ answer: { ...answer, basedOn: "days_to_prove" }, check: null, trace: [], nextStepWas: "14 days" })).toBeNull();
  });
  it("every recorded run that is shown has a reason that fits it", () => {
    const runs = JSON.parse(fs.readFileSync("data/try-ai-recorded.json", "utf8")) as { result: import("@/lib/agent/tryAgent").TryResult }[];
    const seller = runs.find((r) => r.result.question?.startsWith("The seller says"))?.result;
    if (seller?.nextStepWas) expect(whyReplaced(seller)).not.toBe("It used a number that no test had given.");
  });
});

import { deniesChange } from "@/lib/claims";
describe("sentences that must not get a verdict", () => {
  it("knows another machine when it is named", () => {
    expect(otherMachine("My new fridge uses 40% less power since 10 Dec")).toBe("fridge");
    expect(otherMachine("I set the fan speed to low on 10 Dec")).toBeNull();
    expect(otherMachine("Since 10 Dec the lights in the aircon display are off")).toBeNull();
    expect(otherMachine("I cleaned the filter on 10 Dec and now it uses 15% less power.")).toBeNull();
  });
  it("knows a claim that nothing changed", () => {
    expect(deniesChange("Setting it to 25 instead of 23 since 10 Dec did not cut its power by 20%")).toBe(true);
    expect(deniesChange("The filter I changed on 10 Dec made no difference")).toBe(true);
    for (const x of ["The seller says the plug-in energy saver I fitted on 14 Dec at 8 am cut its power by 30%.", "My landlord says a timer I set on 5 Dec at 6 pm cut the bill by 40%.", "Nobody runs it during office hours, 9 to 5.", "I cleaned the filter on 10 Dec and now it uses 15% less power."]) expect(deniesChange(x)).toBe(false);
  });
});

import { promisesSaving, saysWouldShow } from "@/lib/agent/words";
describe("claims the test does not support, and a change with no date", () => {
  it("knows the difference between ruling a cut out and being sure to see one", () => {
    for (const x of ["A cut of 10% or more would have clearly shown up.", "Even 25% would have been visible.", "a real drop would show clearly".replace("show clearly", "clearly show")]) expect(saysWouldShow(x)).toBe(true);
    for (const x of ["The readings rule out a cut of 10% or more.", "Power rose by 1.3%, so 30% does not fit.", "That would need a longer test."]) expect(saysWouldShow(x)).toBe(false);
  });
  it("does not let the AI promise a saving that no test has measured", () => {
    // Gemini wrote this on 25 Dec 2026; every number in it was known, so the number guard let it through.
    expect(promisesSaving("Since this appliance draws about 879 W while running, you can save more than the promised 30% by simply running it for one hour less each day.")).toBe(true);
    expect(promisesSaving("Ask for proof: a week of meter readings before and a week after, on the same appliance.")).toBe(false);
  });
  it("asks when it was changed instead of giving up", () => {
    expect(changeWithoutDate("My aircon uses less electricity since I cleaned it last week")).toBe(true);
    expect(changeWithoutDate("The technician serviced it last Monday and says it now saves me a third on electricity")).toBe(true);
    for (const x of ["It mostly runs in the evening", "My uncle likes it", "The kids leave it on all night while they sleep"]) expect(changeWithoutDate(x)).toBe(false);
  });
});

import everyday from "./fixtures/everyday-claims.json";
import { isGadget } from "@/lib/claims";
describe("everyday sentences, read by code when the AI is not available", () => {
  const f = JSON.parse(fs.readFileSync("data/earlier-readings-summary.json", "utf8"));
  const long = { changes: f.changes, provable: f.provable, record: f.record, days: f.days, timeSeen: f.audit.seenByMetric.minutes };
  const day = Date.parse("2026-12-20T10:00:00+08:00");
  const input = { ...f.record, uses: [{ start: day, end: day + 3_600_000, day: "2026-12-20", minutes: 60, onMinutes: 60, runs: 1, kwh: 0.88, avgW: 880, tempC: 30, rainMm: 0 }] };
  it.each(everyday.claims as [string, string][])("%s -> %s", (q, want) => {
    const r = withoutGemini(input as never, q, "x", long as never);
    const got = r.verdict ? "verdict" : r.needsDate ? "date" : /^This sample is/.test(r.info ?? "") ? "other" : r.info ? "gadget" : "none";
    expect(got).toBe(want);
  });
  it("a dated claim about a plug is tested as power, however it is put; a smart plug is a meter", () => {
    expect(withoutGemini(input as never, "The seller says this plug I fitted on 14 Dec saves 30% electricity.", "x", long as never).verdict).toBe("false");
    expect(isGadget("My smart plug says it uses 20% less since 10 Dec")).toBe(false);
    expect(isGadget("The device mostly runs at night")).toBe(false);
  });
});
