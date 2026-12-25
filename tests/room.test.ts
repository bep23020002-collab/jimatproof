import { describe, expect, it } from "vitest";
import { moodFor } from "@/components/AskAI";
import { odds } from "@/components/HowItWorks";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Room, { BUYS, pose, reach } from "@/components/Room";
import { reactionTo } from "@/components/SellIt";
import { billLength } from "@/components/stage/cast";
import game from "../data/seller-game.json";

const n = (p: number, part: string) => Number(String(pose(p)[part].transform).match(/-?[\d.]+/)![0]);
/** The number the wheels show, read back from where they stand. */
const wheels = (p: number) => {
  const digit = (d: string) => Math.round((-n(p, d) / 100) * 11);
  return (pose(p).d100.opacity ? digit("d100") * 100 : 0) + (pose(p).d10.opacity ? digit("d10") * 10 : 0) + digit("d1");
};

describe("the room follows the number, in proportion", () => {
  it("the wheels show every real result, with the right word", () => {
    for (const p of game.threeDays) {
      expect(wheels(p)).toBe(Math.abs(p));
      expect([pose(p).more.opacity, pose(p).less.opacity]).toEqual(p < 0 ? [1, 0] : [0, 1]);
    }
  });
  it("the bill grows with the electricity used, not more and not less, moving or still", () => {
    const paper = (p: number) => n(p, "paper") - n(100, "paper");
    for (const p of game.threeDays) {
      expect(paper(p) / paper(0)).toBeCloseTo((100 - p) / 100, 6);
      expect(billLength(p) / billLength(0)).toBeCloseTo((100 - p) / 100, 9);
    }
  });
  it("the air conditioner blows harder for more, and rests at the best number", () => {
    const wind = game.threeDays.map((p) => pose(p).wind.opacity as number);
    expect(wind).toEqual([...wind].sort((a, b) => b - a));
    expect(wind.at(-1)).toBe(0);
  });
});

describe("her face beside an answer follows the verdict", () => {
  const face = (verdict: string | null, id = "change") => moodFor({ verdict, check: { id } } as never);
  it("only a measured cut is good news", () => {
    expect([face("true"), face("likely")]).toEqual(["hope", "hope"]);
    expect([face("false"), face("unlikely")]).toEqual(["worry", "worry"]);
    expect([face("not_proven"), face("too_early"), face(null)]).toEqual(["flat", "flat", "flat"]);
    expect(face("true", "share-only-0-6")).toBe("flat");
  });
});

describe("one button: she decides, by a fixed limit", () => {
  it("she says yes to every number from the limit on, and to no other", () => {
    for (const p of game.threeDays) expect(reactionTo(p).mood === "joy").toBe(p >= BUYS);
  });
  it("the real numbers give at least four clearly different faces besides the yes", () => {
    expect(new Set(game.threeDays.map((p) => reactionTo(p).mood))).toEqual(new Set(["glare", "no", "flat", "hope", "joy"]));
  });
  it("her hand comes closer with every better number, and only touches the plug from the limit on", () => {
    const r = game.threeDays.map(reach);
    expect(r).toEqual([...r].sort((a, b) => a - b));
    expect(reach(-15)).toBe(0);
    for (const p of game.threeDays) expect(reach(p) === 1).toBe(p >= BUYS);
    expect(reach(BUYS - 1)).toBeLessThan(0.85);
  });
  it("the plug is in one hand only: his until she buys, then hers, and the RM200 is his", () => {
    const seen = (mood: string, sold: boolean, stamped = false) => [...renderToStaticMarkup(createElement(Room, { opening: -103, mood, sold, stamped })).matchAll(/src="\/art\/(arm|hand|note|aunty-\w+)\.webp"/g)].map((m) => m[1]);
    for (const mood of ["worry", "look", "glare", "no", "flat", "hope"]) {
      expect(seen(mood, false).filter((x) => x === "arm")).toHaveLength(1);
      expect(seen(mood, false).some((x) => ["hand", "note", "aunty-joy", "aunty-shock"].includes(x))).toBe(false);
    }
    expect(new Set(seen("joy", true))).toEqual(new Set(["aunty-joy", "hand", "note"]));
    expect(new Set(seen("shock", true, true))).toEqual(new Set(["aunty-shock"]));
  });
  it("the tries stated on /details are what every order of the real numbers gives", () => {
    const o = odds();
    expect([o.results, o.rest, o.good]).toEqual([23, 22, 7]);
    // Checked against counting: the chance that the first yes comes at try t, over all places the 7 can take among 22.
    const c = (n: number, k: number): number => (k === 0 ? 1 : n < k ? 0 : (c(n - 1, k - 1) * n) / k);
    const at = Array.from({ length: 16 }, (_, k) => c(22 - k - 1, 6) / c(22, 7));
    expect(at.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9);
    expect(at.reduce((a, b, k) => a + b * (k + 1), 0)).toBeCloseTo(o.mean, 9);
    expect(at.slice(0, 5).reduce((a, b) => a + b, 0)).toBeCloseTo(o.within[4], 9);
    expect(o.within.at(-1)).toBeCloseTo(1, 9);
  });
});
