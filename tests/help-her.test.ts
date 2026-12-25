import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { TEST_WORDS, testPicked } from "@/lib/agent/words";
import { EXAMPLES, HELP_HER } from "@/lib/examples";

const runs = JSON.parse(fs.readFileSync("data/try-ai-recorded.json", "utf8")) as { question: string | null; result: { verdict?: string; answer?: { basedOn: string }; trace?: { name: string }[]; pickedByCode?: boolean } }[];

describe("the game's way on, Let AI help her", () => {
  it("arrives at /try with the seller's promise, whole", () => {
    const url = new URL(HELP_HER, "https://jimatproof.vercel.app");
    expect(url.pathname).toBe("/try");
    expect(url.searchParams.get("claim")).toBe(EXAMPLES[0].q);
    expect(EXAMPLES[0].q.length).toBeLessThanOrEqual(300);
  });
  it("is answered at once by a recorded AI run, in which the AI picked the test and code found the promise false", () => {
    const r = runs.find((x) => x.question === EXAMPLES[0].q)?.result;
    expect(r?.verdict).toBe("false");
    expect(r?.pickedByCode).toBeFalsy();
    expect(TEST_WORDS[r!.answer!.basedOn]).toBeTruthy();
    expect(r!.trace!.some((t) => t.name === r!.answer!.basedOn)).toBe(true);
    expect(testPicked(r as never)).toBe("before and after 14 Dec.");
  });
});
