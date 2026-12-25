import { describe, expect, it } from "vitest";
import { moodFor } from "@/components/AskAI";
import { pose } from "@/components/Room";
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
  it("the bill and the clock grow with the electricity used, not more and not less", () => {
    const paper = (p: number) => n(p, "paper") - n(100, "paper");
    for (const p of game.threeDays) {
      expect(paper(p) / paper(0)).toBeCloseTo((100 - p) / 100, 6);
      expect(n(p, "hour") / n(0, "hour")).toBeCloseTo((100 - p) / 100, 6);
      expect(n(p, "pie1") + n(p, "pie2")).toBeCloseTo(n(p, "hour"), 6);
      expect(n(p, "hour")).toBeLessThan(360);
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
