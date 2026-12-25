import { describe, expect, it } from "vitest";
import game from "../data/seller-game.json";
import { loadEarlier } from "@/lib/earlier";

const rows = loadEarlier()!.audit.totals.rows;
const looksGood = (xs: number[]) => xs.filter((p) => p >= 10).length;

describe("the seller game uses the real comparisons, and nothing that dates them", () => {
  it("has the same 3-day comparisons as the audit: how many, how many look like a saving, the biggest", () => {
    const r = rows.find((x) => x.days === 3)!;
    expect([game.threeDays.length, looksGood(game.threeDays), Math.max(...game.threeDays)]).toEqual([r.comparisons, r.plainFalse, r.biggestPct]);
  });
  it("opens on a number nobody buys", () => expect(game.threeDays[0]).toBeLessThan(0));
  it("is sorted by size, in whole percent, with no date or reading", () => {
    expect(game.threeDays).toEqual([...game.threeDays].sort((a, b) => a - b));
    for (const p of game.threeDays) expect(Number.isInteger(p)).toBe(true);
    expect(JSON.stringify(game)).not.toMatch(/\d{4}-\d\d|\d\d:\d\d|Nov|Dec|kwh/i);
  });
});
