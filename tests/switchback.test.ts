import { describe, expect, it } from "vitest";
import type { Reading } from "@/lib/readings";
import { type Block, PLAN, blocksFrom, drawOrder, judgeSwitch, possibleOrders } from "@/lib/switchback";

const blocks = (low: number, high: number, noise: (i: number) => number = () => 0): Block[] => PLAN.order[0].map((setting, i) => ({ session: 0, setting, watts: (setting === "low" ? low : high) + noise(i) }));

describe("the drawn order", () => {
  it("is balanced, never more than two in a row, and does not change", () => {
    const o = PLAN.order[0];
    expect(o.map((x) => (x === "low" ? 23 : 26))).toEqual([23, 23, 26, 26, 23, 23, 26, 23, 26, 26]);
    expect(drawOrder(1, 10, 20261224, 2)).toEqual(PLAN.order);
    const all = possibleOrders(1, 10, 2);
    expect(all).toHaveLength(84);
    for (const [x] of all) {
      expect(x.filter((s) => s === "low")).toHaveLength(5);
      expect(x.map((s) => s[0]).join("")).not.toMatch(/lll|hhh/);
    }
  });
});

describe("judgeSwitch", () => {
  it("sees a clear difference, and the luck figure is one order in 84", () => {
    const r = judgeSwitch(blocks(800, 400, (i) => i * 3), PLAN);
    expect(r.verdict).toBe("seen");
    expect(r.p).toBeCloseTo(1 / 84, 3);
    expect(r.dropPct).toBeGreaterThan(45);
  });
  it("does not see a difference that is not there, a small one, or one the wrong way round", () => {
    expect(judgeSwitch(blocks(700, 700), PLAN).verdict).toBe("not_seen");
    expect(judgeSwitch(blocks(700, 660), PLAN).verdict).toBe("not_seen"); // 6%: perfectly separated, but under 10%
    expect(judgeSwitch(blocks(400, 800), PLAN).verdict).toBe("not_seen");
  });
  it("a slow drift alone is not called a difference", () => {
    expect(judgeSwitch(blocks(700, 700, (i) => -40 * i), PLAN).verdict).toBe("not_seen");
  });
  it("lives with one lost block at each setting, not with two", () => {
    const b = blocks(800, 400);
    const lose = (...at: number[]) => b.map((x, i) => (at.includes(i) ? { ...x, watts: null } : x));
    expect(judgeSwitch(lose(0, 2), PLAN).verdict).toBe("seen");
    expect(judgeSwitch(lose(0, 1), PLAN).verdict).toBe("not_enough");
    expect(judgeSwitch(b.slice(0, 9), PLAN).verdict).toBe("not_enough");
  });
});

describe("blocksFrom", () => {
  it("averages the last 20 minutes of each block above standby, pauses included, and drops a block with a gap", () => {
    const start = Date.parse("2026-01-01T10:00:00+08:00");
    const readings: Reading[] = [];
    for (let s = 0; s < 10 * 30 * 60; s += 10) {
      const block = Math.floor(s / 1800);
      const minute = (s % 1800) / 60;
      if (block === 4 && minute > 12) continue; // the meter went offline
      const on = PLAN.order[0][block] === "low" ? true : minute < 10 || minute >= 20; // 26 °C: off for half of the measured part
      readings.push({ t: start + s * 1000, w: on ? 884 : 4 });
    }
    const b = blocksFrom(readings, [start], PLAN, 4);
    expect(b[0].watts).toBeCloseTo(880, -1);
    expect(b[2].watts).toBeCloseTo(440, -1);
    expect(b[4].watts).toBeNull();
    expect(judgeSwitch(b, PLAN).verdict).toBe("seen");
  });
});
