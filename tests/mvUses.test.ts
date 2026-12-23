import { describe, expect, it } from "vitest";
import { type Use, verifyUses } from "@/lib/mvUses";
import { localTime } from "@/lib/readings";
import { blockPermutationTest, linearFit, permutationTest } from "@/lib/stats";

describe("stats", () => {
  it("permutation test is deterministic and detects a clear drop", () => {
    const a = permutationTest([10, 11, 12, 13, 12, 11], [7, 8, 7, 8]);
    const b = permutationTest([10, 11, 12, 13, 12, 11], [7, 8, 7, 8]);
    expect(a.p).toBe(b.p);
    expect(a.p).toBeLessThan(0.05);
    expect(permutationTest([10, 11, 12], [11, 12, 10]).p).toBeGreaterThan(0.3);
  });
  it("whole-day shuffle: many uses on few days are not many pieces of evidence", () => {
    const before = [1, 2, 3].flatMap((d) => [10, 11, 12, 11].map((value) => ({ value, block: `b${d}` })));
    const after = [1, 2].flatMap((d) => [7, 8, 7, 8].map((value) => ({ value, block: `a${d}` })));
    const single = permutationTest(before.map((x) => x.value), after.map((x) => x.value));
    const day = blockPermutationTest(before, after);
    expect(single.p).toBeLessThan(0.001); // 12 uses against 8 look overwhelming...
    expect(day.exact).toBe(true);
    expect(day.p).toBeCloseTo(1 / 10); // ...but 3 days against 2 can be split in only 10 ways
  });
  it("whole-day shuffle: sampled p agrees with the exact one", () => {
    const rows = (vals: number[], k: string) => vals.map((value, i) => ({ value, block: `${k}${i}` }));
    const b = rows([10, 12, 9, 11, 13, 8, 12], "b");
    const c = rows([9, 8, 10, 7, 11, 8], "a");
    const exact = blockPermutationTest(b, c, 20_000);
    const sampled = blockPermutationTest(b, c, 1_500);
    expect(exact.exact).toBe(true);
    expect(sampled.exact).toBe(false);
    expect(Math.abs(exact.p - sampled.p)).toBeLessThan(0.03);
  });
  it("whole-day shuffle: a day with the change in the middle counts on both sides", () => {
    const t = blockPermutationTest([{ value: 5, block: "d1" }, { value: 6, block: "d2" }], [{ value: 4, block: "d2" }, { value: 3, block: "d3" }]);
    expect([t.blocksBefore, t.blocksAfter]).toEqual([2, 2]);
  });
  it("fits a line", () => {
    const f = linearFit([1, 2, 3, 4], [3, 5, 7, 9])!;
    expect(f.a).toBeCloseTo(1);
    expect(f.b).toBeCloseTo(2);
    expect(f.r2).toBeCloseTo(1);
    expect(linearFit([2, 2, 2], [1, 2, 3])).toBeNull();
  });
});

/** A use on `day` starting at local `hour`, lasting `minutes`, averaging `avgW`, at `tempC` outside. */
function use(day: string, hour: number, minutes: number, avgW: number, tempC: number): Use {
  const start = localTime(day, hour);
  const kwh = Math.round(((avgW * minutes) / 60 / 1000) * 1000) / 1000;
  return { id: `${day}-${hour}`, start, end: start + minutes * 60_000, day, minutes, onMinutes: minutes, kwh, avgW, tempC, rainMm: 0 };
}

// Normal afternoons: power rises with outdoor temperature (about 40 W per °C).
const normal: Use[] = [
  use("2026-12-19", 13, 90, 820, 29),
  use("2026-12-19", 15.5, 60, 900, 31),
  use("2026-12-20", 11, 120, 860, 30),
  use("2026-12-20", 14, 100, 940, 32),
  use("2026-12-21", 14.5, 90, 900, 31),
  use("2026-12-22", 13, 80, 780, 28),
];
const actionAt = localTime("2026-12-23", 7);
/** Three more normal afternoons, so that a proof is possible at all with whole-day shuffling. */
const longer: Use[] = [use("2026-12-16", 14, 85, 850, 29.5), use("2026-12-17", 13, 95, 885, 30.5), use("2026-12-18", 15, 100, 910, 31), ...normal];

describe("verifyUses (per use, weather-adjusted)", () => {
  it("verifies a setting change even on hotter days", () => {
    const after = [use("2026-12-23", 13, 90, 800, 32), use("2026-12-23", 16, 60, 780, 31), use("2026-12-24", 12, 100, 760, 31), use("2026-12-24", 15, 80, 790, 32)];
    const r = verifyUses([...longer, ...after], { actionAt, windowId: "day", metric: "avgW", predictedPct: 15 });
    expect(r.weatherAdjusted).toBe(true);
    expect(r.weatherModel!.b).toBeGreaterThan(20);
    expect(r.changePct!).toBeLessThan(-10);
    expect(r.test!.p).toBeLessThan(0.05);
    expect(r.overall).toBe("verified");
  });
  it("does not call hot weather alone a saving or a failure", () => {
    // Same behaviour as normal, just hotter: weather-adjusted values stay near 100 %.
    const after = [use("2026-12-23", 13, 90, 980, 34), use("2026-12-23", 16, 60, 1000, 34.5), use("2026-12-24", 12, 100, 960, 33.5)];
    const r = verifyUses([...normal, ...after], { actionAt, windowId: "day", metric: "avgW" });
    expect(r.overall).toBe("not_verified");
    expect(Math.abs(r.changePct!)).toBeLessThan(10);
  });
  it("verifies a timer with minutes per use", () => {
    const after = [use("2026-12-23", 13, 55, 880, 30), use("2026-12-23", 16, 50, 890, 31), use("2026-12-24", 12, 58, 870, 30), use("2026-12-24", 15, 52, 900, 31)];
    const r = verifyUses([...longer, ...after], { actionAt, windowId: "day", metric: "minutes" });
    expect(r.weatherAdjusted).toBe(false);
    expect(r.overall).toBe("verified");
  });
  it("four normal days and two after are too few to prove even a large drop, and it says so", () => {
    const after = [use("2026-12-23", 13, 90, 600, 32), use("2026-12-23", 16, 60, 590, 31), use("2026-12-24", 12, 100, 580, 31), use("2026-12-24", 15, 80, 600, 32)];
    const r = verifyUses([...normal, ...after], { actionAt, windowId: "day", metric: "avgW" });
    expect(r.test!.minP).toBeCloseTo(1 / 15, 3);
    expect(r.overall).toBe("likely");
    expect(r.notes.join(" ")).toContain("Too few days to prove anything yet");
  });
  it("needs two days before calling it verified", () => {
    const after = [use("2026-12-23", 13, 55, 700, 30), use("2026-12-23", 15, 50, 690, 31), use("2026-12-23", 17, 52, 680, 30)];
    const r = verifyUses([...normal, ...after], { actionAt, windowId: "day", metric: "avgW" });
    expect(r.overall).toBe("likely");
  });
  it("waits for enough uses, ignores other windows and the use that spans the change", () => {
    const spanning = use("2026-12-23", 6.5, 60, 900, 27); // 06:30–07:30, across the change
    const evening = use("2026-12-23", 20, 60, 500, 27);
    const r = verifyUses([...normal, spanning, evening, use("2026-12-23", 13, 60, 700, 30)], { actionAt, windowId: "day", metric: "avgW" });
    expect(r.rows.filter((x) => x.side === "after")).toHaveLength(1);
    expect(r.overall).toBe("waiting");
  });
});
