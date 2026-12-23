import { describe, expect, it } from "vitest";
import { auditMethods, everyTime, gameRounds, withPauses } from "@/lib/audit";
import type { DayStats } from "@/lib/days";
import type { Use } from "@/lib/mvUses";
import { localTime } from "@/lib/readings";
import { rng } from "@/lib/stats";

/** Twenty days in which nothing changes, but people use the unit for very different lengths of time. */
function record(spread: number) {
  const rand = rng(3);
  const uses: Use[] = [];
  const days: DayStats[] = [];
  for (let i = 0; i < 20; i++) {
    const day = `2026-11-${String(5 + i).padStart(2, "0")}`;
    const mood = 1 + (rand() - 0.5) * spread; // the same for every use that day
    let total = 0;
    for (const hour of [10, 14, 20]) {
      const minutes = Math.round(60 * mood);
      const start = localTime(day, hour);
      const kwh = (900 * minutes) / 60_000;
      total += kwh;
      uses.push({ id: `${day}-${hour}`, start, end: start + minutes * 60_000, day, minutes, onMinutes: minutes, kwh, avgW: 900, tempC: null, rainMm: 0 });
    }
    days.push({ day, windows: { all: { coverage: 1, applianceKwh: total } } } as unknown as DayStats);
  }
  return { uses, days };
}

describe("audit: who finds savings when nothing changed?", () => {
  it("a plain comparison is fooled by day-to-day habits far more often than the checker", () => {
    const r = auditMethods(record(1.8));
    expect(r.total.tests).toBeGreaterThan(100);
    expect(r.total.plain / r.total.tests).toBeGreaterThan(0.03);
    expect(r.total.checker).toBeLessThan(r.total.plain / 3);
    expect(r.totals.rows.find((d) => d.days === 7)!.comparisons).toBe(7);
  });
  it("power in each use sees a real cut that daily habits hide from the total, and stays quiet when nothing changed", () => {
    const week = auditMethods(record(1.8)).totals.rows.find((d) => d.days === 7)!;
    expect(week.checkerSeen).toBe(week.comparisons);
    expect(week.checkerFalse).toBe(0);
  });
  it("one day against one day is never called proven", () => {
    const day = auditMethods(record(1.8)).totals.rows.find((d) => d.days === 1)!;
    expect(day.comparisons).toBeGreaterThan(10);
    expect(day.checkerSeen).toBe(0);
    expect(day.tooEarly).toBe(day.comparisons);
  });
  it("at any hour and after any number of days: no false saving, and a real cut is seen, once there is a week on each side", () => {
    const { uses } = record(1.8);
    const r = everyTime(uses, uses.at(-1)!.end, 12);
    expect(r.week.tests).toBeGreaterThan(20);
    expect(r.week.tests).toBeLessThan(r.noRule.tests);
    expect(r.week.falseSavings).toBe(0);
    expect(r.week.seen).toBe(r.week.tests);
    expect(r.week.wrongNo).toBe(0);
  });
  it("game rounds carry percentages only, never a date or a reading", () => {
    const rounds = gameRounds(record(1.8));
    expect(rounds).toHaveLength(5);
    expect(rounds.map((x) => x.truth)).toEqual(["nothing", "cut", "nothing", "cut", "nothing"]);
    expect(JSON.stringify(rounds)).not.toMatch(/20\d\d-|kwh|"at"/i);
    expect(rounds.filter((x) => x.truth === "nothing").every((x) => x.verdict !== "verified")).toBe(true);
  });
  it("nobody finds a saving in a perfectly regular house", () => {
    const r = auditMethods(record(0));
    expect(r.total.plain).toBe(0);
    expect(r.total.checker).toBe(0);
  });
  it("counts every measure, and the parts add up", () => {
    const r = auditMethods(record(1.8));
    const sum = Object.values(r.byMetric).reduce((s, t) => s + t.tests, 0);
    expect(sum).toBe(r.total.tests);
  });
});

describe("withPauses", () => {
  it("removes the share of running time and energy, and keeps the length of the use", () => {
    const run = { start: 0, end: 100 * 60_000, minutes: 100, meanW: 900, medianW: 900, kwh: 1.5 };
    const out = withPauses(run, 0.2, 10);
    expect(out).toHaveLength(3);
    expect(out[0].start).toBe(0);
    expect(out.at(-1)!.end).toBeCloseTo(run.end, 3);
    expect(out.reduce((s, r) => s + r.minutes, 0)).toBeCloseTo(80, 6);
    expect(out.reduce((s, r) => s + r.kwh, 0)).toBeCloseTo(1.2, 6);
  });
});
