import { describe, expect, it } from "vitest";
import { analyse, claimChange, claimHotter, claimInverter, claimNightOnly, slopeTest } from "@/lib/claims";
import { type Reading, localTime } from "@/lib/readings";
import type { WeatherData } from "@/lib/weather";

function flat(from: number, minutes: number, w: number): Reading[] {
  const out: Reading[] = [];
  for (let t = from; t < from + minutes * 60_000; t += 10_000) out.push({ t, w });
  return out;
}

/** Days of standby with afternoon air-conditioner cycling (fixed speed, ~900 W). */
function house(days: string[], runMin: (i: number) => number, w = 900): Reading[] {
  const rs: Reading[] = [];
  days.forEach((d, i) => {
    const start = localTime(d, 8);
    let t = start;
    rs.push(...flat(t, 5 * 60, 4)); // 08:00–13:00 standby
    t += 5 * 3_600_000;
    for (let k = 0; k < 3; k++) {
      rs.push(...flat(t, runMin(i), w), ...flat(t + runMin(i) * 60_000, 10, 4));
      t += (runMin(i) + 10) * 60_000;
    }
    rs.push(...flat(t, (start + 24 * 3_600_000 - t) / 60_000, 4));
  });
  return rs;
}

const days = ["2026-12-19", "2026-12-20", "2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24"];

describe("claims", () => {
  it("rejects 'only at night' for an afternoon load and flags a fixed-speed signature", () => {
    const a = analyse(house(days, () => 40), null);
    expect(claimNightOnly(a).verdict).toBe("false");
    expect(claimInverter(a).verdict).toBe("unlikely");
  });
  it("finds a positive slope with temperature when hotter days run longer", () => {
    const x = [27, 28, 29, 30, 31, 32, 33, 34];
    const y = x.map((v) => 20 + 8 * (v - 27) + (v % 2));
    const t = slopeTest(x, y)!;
    expect(t.slope).toBeGreaterThan(5);
    expect(t.p).toBeLessThan(0.01);
  });
  it("does not prove the hotter claim without temperatures", () => {
    expect(claimHotter(analyse(house(days, () => 40), null)).verdict).toBe("not_proven");
  });
  it("uses outdoor temperature when weather is given", () => {
    const hours: WeatherData["hours"] = {};
    days.forEach((d, i) => {
      for (let h = 0; h < 24; h++) hours[`${d}T${String(h).padStart(2, "0")}:00`] = [27 + i, 80, 0];
    });
    const a = analyse(house(days, (i) => 25 + 8 * i), { place: "x", source: "x", hours });
    expect(claimHotter(a).verdict).toBe("likely");
  });
  it("checks a change: a real drop after the change date, and no claim for an unchanged series", () => {
    // 3 uses against 3 can never reach "true": even a clean split has a 1-in-20 chance of being luck.
    const small = analyse([...house(days.slice(0, 3), () => 45), ...house(days.slice(3), () => 45, 620)], null);
    expect(claimChange(small, localTime("2026-12-22", 8)).verdict).toBe("likely");
    const eight = ["2026-12-17", "2026-12-18", ...days];
    const changed = analyse([...house(eight.slice(0, 4), () => 45), ...house(eight.slice(4), () => 45, 620)], null);
    expect(claimChange(changed, localTime("2026-12-21", 8)).verdict).toBe("true");
    const same = analyse(house(days, () => 45), null);
    expect(["false", "not_proven"]).toContain(claimChange(same, localTime("2026-12-22", 8)).verdict);
  });
});

import { checkNumbers } from "@/lib/agent/guard";

describe("number guard: small numbers", () => {
  it("lets a small bare count through, but not a small quantity with a unit", () => {
    expect(checkNumbers("Three checks ran; 2 of them agree.", []).ok).toBe(true);
    expect(checkNumbers("We would need 12 days of normal use.", []).unknown).toEqual(["12"]);
    expect(checkNumbers("That is 8% less, or RM 4 a month.", []).unknown).toEqual(["8", "4"]);
    expect(checkNumbers("We would need 14 days of normal use, 8% less.", [14, 8.1]).ok).toBe(true);
  });
});
