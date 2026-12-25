import { describe, expect, it } from "vitest";
import { BUYS } from "@/components/stage/cast";
import { lessonOf, reactionTo } from "@/components/SellIt";
import { clue, deal, type Slip } from "@/lib/hands";
import game from "../data/seller-game.json";

/** The same chance every time the tests run. */
const chance = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const rounds = Array.from({ length: 3000 }, (_, k) => deal(game, BUYS, false, chance(k + 1)));
const later = Array.from({ length: 3000 }, (_, k) => deal(game, BUYS, true, chance(k + 1)));
const sells = (s: Slip) => s.pct >= BUYS;
const by = (hand: Slip[], best: (a: Slip, b: Slip) => boolean) => hand.reduce((a, b) => (best(b, a) ? b : a));
const shortest = (hand: Slip[]) => by(hand, (a, b) => a.ran < b.ran);
const longest = (hand: Slip[]) => hand.filter((s) => s.ran === Math.max(...hand.map((x) => x.ran)));

describe("the real readings follow the rule that the game teaches", () => {
  it("one clue for each number, and every clue points the right way", () => {
    expect(game.ran).toHaveLength(game.threeDays.length);
    for (const [k, ran] of game.ran.entries()) {
      if (ran < 0) expect(game.threeDays[k]).toBeGreaterThan(0);
      if (ran > 0) expect(game.threeDays[k]).toBeLessThan(0);
    }
  });
  it("8 ran less and 6 of them sell; one more sells with no change in time", () => {
    const less = game.threeDays.filter((_, k) => game.ran[k] < 0);
    expect([less.length, less.filter((p) => p >= BUYS).length]).toEqual([8, 6]);
    expect(game.threeDays.filter((p, k) => p >= BUYS && game.ran[k] >= 0)).toEqual([21]);
  });
});

describe("the hands, over 3000 rounds of each kind", () => {
  it("are three slips each, all real, with their own clue, and no slip comes twice", () => {
    for (const hands of [...rounds, ...later]) {
      const slips = hands.flat();
      expect(hands.every((h) => h.length === 3)).toBe(true);
      expect(new Set(slips.map((s) => s.id)).size).toBe(slips.length);
      for (const s of slips) expect([s.pct, s.ran]).toEqual([game.threeDays[s.id], game.ran[s.id]]);
      expect(slips.some((s) => s.id === 0)).toBe(false);
    }
  });
  it("the first cannot sell, and its best slip gets an “almost”", () => {
    for (const [hand] of rounds) {
      expect(hand.some(sells)).toBe(false);
      expect(hand.map((s) => Math.sign(s.ran)).sort()).toEqual([-1, 0, 1].sort());
      expect([9, 19]).toContain(shortest(hand).pct);
    }
    expect(new Set(rounds.map(([h]) => shortest(h).pct))).toEqual(new Set([9, 19]));
    for (const p of [9, 19]) expect(reactionTo(p).says(p)).toBe(`${p}%? Almost…`);
  });
  it("every later one holds one slip that ran less, and it sells: a little less first, then the two that ran least", () => {
    for (const [hands, from] of [...rounds.map((h) => [h, 1] as const), ...later.map((h) => [h, 0] as const)]) {
      const ran = hands.slice(from).map((hand) => {
        expect(hand.filter((s) => s.ran < 0)).toHaveLength(1);
        expect(sells(shortest(hand))).toBe(true);
        return shortest(hand).ran;
      });
      expect(ran).toEqual([-1, -2, -2, -1, -1, -1]);
    }
  });
  it("the shortest bar sells on try 2, the longest never does, whatever the round", () => {
    for (const hands of rounds) expect(hands.findIndex((h) => sells(shortest(h)))).toBe(1);
    for (const hands of [...rounds, ...later]) for (const hand of hands) expect(longest(hand).some(sells)).toBe(false);
  });
  it("chance places the slips, and the seller with no change in time never comes in the first hand", () => {
    for (const place of [0, 1, 2]) {
      const share = rounds.filter((h) => sells(h[1][place]) && h[1][place].ran < 0).length / rounds.length;
      expect(share).toBeGreaterThan(0.29);
      expect(share).toBeLessThan(0.38);
    }
    expect(new Set(rounds.map((h) => h.findIndex((x) => x.some((s) => s.pct === 21))))).toEqual(new Set([1, 2, 3, 4, 5]));
  });
  it("the end says “ran less” only when the slip that sold says so", () => {
    for (const [k, p] of game.threeDays.entries()) if (p >= BUYS) expect(lessonOf(game.ran[k]).join(" ").includes("ran less")).toBe(p !== 21);
  });
  it("each clue has its words for a screen reader", () => expect([-2, -1, 0, 1, 2].map(clue)).toEqual(["AC ran less", "AC ran less", "AC ran about the same", "AC ran longer", "AC ran longer"]));
});
