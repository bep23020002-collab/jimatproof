import { describe, expect, it } from "vitest";
import { proofFor } from "@/lib/earlier";

// A made-up table in the same shape as data/earlier-readings-summary.json "provable".
const table = [
  { windowId: "day", metric: "avgW" as const, cutPct: 10, catches7Pct: 30, catches14Pct: 48, catches21Pct: 55, catches28Pct: 50 },
  { windowId: "day", metric: "avgW" as const, cutPct: 20, catches7Pct: 63, catches14Pct: 100, catches21Pct: 98, catches28Pct: 100 },
  { windowId: "day", metric: "avgW" as const, cutPct: 30, catches7Pct: 80, catches14Pct: 100, catches21Pct: 100, catches28Pct: 100 },
  { windowId: "day", metric: "minutes" as const, cutPct: 10, catches7Pct: 0, catches14Pct: null },
];

describe("proofFor: how long a test must run, from the table", () => {
  it("cannot prove a cut that even 28 days catch less than 80% of the time", () => {
    const p = proofFor(table, "day", "avgW", 10)!;
    expect(p.daysNeeded).toBeNull();
    expect(p.basedOnCutPct).toBe(10);
    expect(p.caught).toEqual([
      { days: 14, pct: 48 },
      { days: 21, pct: 55 },
      { days: 28, pct: 50 },
    ]);
    expect(p.inWords).toContain("cannot prove it within four weeks");
  });
  it("gives the fewest days that reach 80%", () => {
    expect(proofFor(table, "day", "avgW", 20)?.daysNeeded).toBe(14);
    // 7 days already catch 80%, but a verdict needs a week on each side.
    expect(proofFor(table, "day", "avgW", 30)?.daysNeeded).toBe(14);
  });
  it("judges a cut between two sizes by the smaller one, and says the size was not tested", () => {
    const p = proofFor(table, "day", "avgW", 25)!;
    expect(p.basedOnCutPct).toBe(20);
    expect(p.daysNeeded).toBe(14);
    expect(p.inWords).toContain("25% cut was not tested");
    expect(proofFor(table, "day", "avgW", 60)?.basedOnCutPct).toBe(30);
  });
  it("cannot back a cut smaller than any in the table", () => {
    const p = proofFor(table, "day", "avgW", 5)!;
    expect(p.daysNeeded).toBeNull();
    expect(p.basedOnCutPct).toBeNull();
  });
  it("treats a missing rate as not caught and leaves out lengths the table does not have", () => {
    const p = proofFor(table, "day", "minutes", 10)!;
    expect(p.daysNeeded).toBeNull();
    expect(p.caught.map((c) => c.days)).toEqual([14]); // 7 days can never give a verdict
    expect(p.inWords).toContain("within 14 days");
  });
  it("has no answer when the table has no rows for the window and metric", () => {
    expect(proofFor(table, "night", "avgW", 10)).toBeNull();
    expect(proofFor(table, "day", "kwh", 10)).toBeNull();
  });
});
