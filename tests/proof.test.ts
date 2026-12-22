import { describe, expect, it } from "vitest";
import { proofFor } from "@/lib/earlier";

// A made-up table in the same shape as data/earlier-readings-summary.json "provable".
const table = [
  { windowId: "day", metric: "avgW" as const, cutPct: 10, catches7Pct: 30, catches14Pct: 48 },
  { windowId: "day", metric: "avgW" as const, cutPct: 20, catches7Pct: 63, catches14Pct: 100 },
  { windowId: "day", metric: "avgW" as const, cutPct: 30, catches7Pct: 80, catches14Pct: 100 },
  { windowId: "day", metric: "minutes" as const, cutPct: 10, catches7Pct: 0, catches14Pct: null },
];

describe("proofFor: how long a test must run, from the table", () => {
  it("needs more than two weeks when neither 7 nor 14 days reach 80%", () => {
    expect(proofFor(table, "day", "avgW", 10)).toEqual({ daysNeeded: 21, basedOnCutPct: 10, caught7Pct: 30, caught14Pct: 48 });
  });
  it("gives 14 or 7 days only when the table reaches 80%", () => {
    expect(proofFor(table, "day", "avgW", 20)?.daysNeeded).toBe(14);
    expect(proofFor(table, "day", "avgW", 30)?.daysNeeded).toBe(7);
  });
  it("judges a cut between two sizes by the smaller one, never more hopeful than the table", () => {
    const p = proofFor(table, "day", "avgW", 25);
    expect(p?.basedOnCutPct).toBe(20);
    expect(p?.daysNeeded).toBe(14);
    expect(proofFor(table, "day", "avgW", 60)?.basedOnCutPct).toBe(30);
  });
  it("needs more than two weeks for a cut smaller than any in the table", () => {
    expect(proofFor(table, "day", "avgW", 5)).toEqual({ daysNeeded: 21, basedOnCutPct: null, caught7Pct: null, caught14Pct: null });
  });
  it("treats a missing rate as not caught", () => {
    expect(proofFor(table, "day", "minutes", 10)?.daysNeeded).toBe(21);
  });
  it("has no answer when the table has no rows for the window and metric", () => {
    expect(proofFor(table, "night", "avgW", 10)).toBeNull();
    expect(proofFor(table, "day", "kwh", 10)).toBeNull();
  });
});
