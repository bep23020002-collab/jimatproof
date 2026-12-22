import { describe, expect, it } from "vitest";
import type { Use } from "@/lib/mvUses";
import { localTime } from "@/lib/readings";
import { rng } from "@/lib/stats";
import { validate } from "@/lib/validate";

/** Six days of afternoon uses with realistic noise and weather; nothing changes. */
function steadyUses(): Use[] {
  const rand = rng(7);
  const out: Use[] = [];
  const days = ["2026-12-19", "2026-12-20", "2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24"];
  for (const day of days)
    for (const hour of [11, 14, 16]) {
      const tempC = 28 + rand() * 5;
      const avgW = Math.round(500 + 40 * tempC + (rand() - 0.5) * 120);
      const start = localTime(day, hour);
      const minutes = 60 + Math.round(rand() * 60);
      out.push({ id: `${day}-${hour}`, start, end: start + minutes * 60_000, day, minutes, onMinutes: minutes, kwh: (avgW * minutes) / 60_000, avgW, tempC, rainMm: 0 });
    }
  return out;
}

describe("method validation on unchanged data", () => {
  const v = validate(steadyUses(), "day", "avgW");
  it("runs placebo tests and never claims a saving when nothing changed", () => {
    expect(v.placebo.length).toBeGreaterThanOrEqual(6);
    expect(v.falseClaims).toBe(0);
  });
  it("catches large injected cuts more often than small ones", () => {
    const rate = (e: number) => v.detection.find((d) => d.effectPct === e)!.rate;
    expect(rate(30)).toBeGreaterThanOrEqual(rate(10));
    expect(rate(30)).toBeGreaterThan(0.5);
    expect(v.minDetectablePct).not.toBeNull();
  });
  it("says when there is not enough data", () => {
    const few = validate(steadyUses().slice(0, 4), "day", "avgW");
    expect(few.placebo).toHaveLength(0);
    expect(few.note).toContain("Not enough uses");
    expect(few.simulation).toBeNull();
  });
});

describe("simulated full loop", () => {
  it("shows a clearly injected cut as verified on real-looking uses", () => {
    const v = validate(steadyUses(), "day", "avgW", [10, 15, 20, 30], 25);
    expect(v.simulation).not.toBeNull();
    expect(v.simulation!.cutPct).toBe(25);
    expect(["verified", "likely"]).toContain(v.simulation!.result.overall);
    expect(v.simulation!.result.changePct!).toBeLessThan(-15);
  });
});

import { signatureConflicts } from "@/lib/agent/steps";

describe("owner vs signature", () => {
  const sig = { stepW: 895, stepP10W: 830, stepP90W: 945, medianPauseMin: 10.3 } as never;
  it("flags an inverter claim on a fixed-speed-looking load", () => {
    expect(signatureConflicts(sig, "Midea AirStill 1.5 HP inverter")).toHaveLength(1);
    expect(signatureConflicts(sig, "living-room air conditioner")).toHaveLength(0);
    expect(signatureConflicts(sig, null)).toHaveLength(0);
  });
});
