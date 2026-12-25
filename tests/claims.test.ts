import { describe, expect, it } from "vitest";
import { analyse, changeAbout, changeFacts, claimChange, claimHotter, claimInverter, claimNightOnly, judgeChange, judgeNotPower, noteHour, slopeTest } from "@/lib/claims";
import { STEADY_SPREAD_PCT, powerBand, steadyEachSide } from "@/lib/mvUses";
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
    // Three days against three: too early, however clean the split looks.
    const small = analyse([...house(days.slice(0, 3), () => 45), ...house(days.slice(3), () => 45, 620)], null);
    expect(claimChange(small, localTime("2026-12-22", 8)).verdict).toBe("too_early");
    const long = Array.from({ length: 16 }, (_, i) => `2026-12-${String(5 + i).padStart(2, "0")}`);
    const at = localTime(long[8], 8);
    const changed = analyse([...house(long.slice(0, 8), () => 45), ...house(long.slice(8), () => 45, 620)], null);
    expect(claimChange(changed, at).verdict).toBe("true");
    expect(claimChange(analyse(house(long, () => 45), null), at).verdict).toBe("not_proven");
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

import { claimP, verifyUses as verify } from "@/lib/mvUses";

describe("a claim that names a size", () => {
  const uses = (days: number, from: number, watts: number) =>
    Array.from({ length: days }, (_, d) => d).flatMap((d) =>
      [10, 15].map((h) => {
        const day = new Date(Date.UTC(2026, 10, from + d)).toISOString().slice(0, 10);
        const start = localTime(day, h);
        const avgW = watts + ((d * 7 + h) % 5) * 6;
        return { id: `${day}-${h}`, start, end: start + 3_600_000, day, minutes: 60, onMinutes: 60, kwh: avgW / 1000, avgW, tempC: null, rainMm: 0 };
      }),
    );
  const input = (after: number) => ({ uses: [...uses(12, 1, 900), ...uses(8, 13, after)] }) as never;
  const at = localTime("2026-11-13", 8);
  it("nothing changed: a claimed 30% is false, not just unproven", () => {
    const r = claimChange(input(895), at, "avgW", "all", 30);
    expect(r.verdict).toBe("false");
    expect(r.evidence).toContain("rule out a cut of 10% or more");
    expect(claimChange(input(895), at).verdict).toBe("not_proven");
  });
  it("a real 30% cut: the claim holds", () => {
    expect(claimChange(input(630), at, "avgW", "all", 30).verdict).toBe("true");
  });
  it("a real 20% cut that drifts to 18% is not called false when someone claims 20%", () => {
    const r = claimChange(input(738), at, "avgW", "all", 20);
    expect(r.verdict).toBe("true");
  });
  it("a real 15% cut sold as 40%: false, and the real drop is still reported", () => {
    const r = claimChange(input(765), at, "avgW", "all", 40);
    expect(r.verdict).toBe("false");
    expect(r.evidence).toMatch(/1[45](\.\d)?% less power/);
  });
  it("under a week on a side is too early, even for a huge drop", () => {
    const few = { uses: [...uses(2, 11, 900), ...uses(2, 13, 900)] } as never;
    expect(claimChange(few, at, "avgW", "all", 30).verdict).toBe("too_early");
    const huge = { uses: [...uses(12, 1, 900), ...uses(4, 13, 300)] } as never;
    expect(claimChange(huge, at).verdict).toBe("too_early");
    expect(claimChange(huge, at).evidence).toContain("4 after it");
    expect(claimP(verify((few as { uses: never }).uses, { actionAt: at, windowId: "all", metric: "avgW" }), 30)).toBeGreaterThanOrEqual(0.05);
  });
});

describe("claims about hours or the bill are not judged as power", () => {
  it("reads what the claim is about from its words", () => {
    expect(changeAbout("My landlord says a timer I set on 5 Dec at 6 pm cut the bill by 40%.")).toBe("running_time");
    expect(changeAbout("Since 5 Dec we switch it off earlier.")).toBe("running_time");
    expect(changeAbout("The new filter cut the bill by 20%")).toBe("bill_or_total");
    expect(changeAbout("The technician cleaned the filter on 10 Dec at 9 am and now it uses 15% less electricity.")).toBe("bill_or_total");
    expect(changeAbout("The seller says the plug-in energy saver I fitted on 14 Dec at 8 am cut its power by 30%.")).toBe("power");
    expect(changeAbout("The technician fixed it on 10 Dec")).toBeNull();
    expect(changeAbout("My new thermostat setting of 25 degrees on 10 Dec saved 20%")).toBe("thermostat_setting");
    expect(changeAbout("Since 10 Dec we set it to 26 and the power fell by 20%")).toBe("thermostat_setting");
    expect(changeAbout("The new filter from 10 Dec saves 15%")).toBe("bill_or_total");
    // A device that is only plugged in can only work through the power, however the seller puts it.
    expect(changeAbout("The seller says the plug-in saver I fitted on 14 Dec cuts my electricity by 30%.")).toBe("power");
    expect(changeAbout("The seller says this plug-in saver I fitted on 10 Dec saves 30% electricity")).toBe("power");
    expect(changeAbout("This new timer saver from 5 Dec cut the bill")).toBe("running_time");
    expect(changeAbout("I fitted it on 14 Dec and it draws 20% less")).toBe("power");
  });
  it("never answers True or False, and says what the power did", () => {
    const at = localTime("2026-12-05", 8);
    const uses = analyse(house(Array.from({ length: 28 }, (_, i) => new Date(Date.UTC(2026, 10, 21 + i)).toISOString().slice(0, 10)), () => 45), null).uses;
    const f = changeFacts(uses, at);
    expect(judgeChange(f, "avgW", 40).verdict).toBe("false");
    for (const about of ["running_time", "bill_or_total", "thermostat_setting"] as const) {
      const r = judgeNotPower(f, about, 40, { checker: 2, comparisons: 16 });
      expect(r.verdict).toBe("not_proven");
      expect(r.evidence).toContain("while running, it drew");
    }
    expect(judgeNotPower({ ...f, weekEachSide: false }, "running_time").verdict).toBe("too_early");
  });
});

describe("noteHour", () => {
  it("says when the sample house was judged from another hour than the one asked for", () => {
    const ready = { ...changeFacts([], localTime("2026-12-05", 8)), at: "2026-12-05 08:00" };
    const r = { id: "change", claim: "c", verdict: "not_proven" as const, evidence: "e.", rule: "r" };
    expect(noteHour(r, ready, Date.parse("2026-12-05T18:00:00+08:00")).evidence).toBe("e. (The sample house has one result a day, for a change at 08:00.)");
    expect(noteHour(r, ready, localTime("2026-12-05", 8))).toBe(r);
    expect(noteHour(r, null, Date.parse("2026-12-05T18:00:00+08:00"))).toBe(r);
  });
});

describe("a change is judged only when the appliance drew a steady power on each side", () => {
  const days = Array.from({ length: 28 }, (_, i) => new Date(Date.UTC(2026, 10, 21 + i)).toISOString().slice(0, 10));
  const at = localTime("2026-12-05", 8);
  const base = analyse(house(days, () => 45), null).uses;
  it("a steady machine with a real 30% cut is still judged: the cut itself does not count as unsteady", () => {
    const cut = base.map((u) => (u.start >= at ? { ...u, avgW: u.avgW * 0.7, kwh: u.kwh * 0.7 } : u));
    expect(steadyEachSide(cut, at)).toEqual({ steady: true, worst: null });
    expect(judgeChange(changeFacts(cut, at)).verdict).toBe("true");
  });
  it("a machine whose power swings from use to use is not judged, whatever the numbers say", () => {
    const swing = base.map((u, i) => {
      const k = (u.start >= at ? 0.7 : 1) * (i % 3 === 0 ? 0.6 : i % 3 === 1 ? 1 : 1.4);
      return { ...u, avgW: u.avgW * k, kwh: u.kwh * k };
    });
    const s = steadyEachSide(swing, at);
    expect(s.steady).toBe(false);
    expect(s.worst!.spreadPct).toBeGreaterThanOrEqual(STEADY_SPREAD_PCT);
    const r = judgeChange(changeFacts(swing, at), "avgW", 30);
    expect(r.verdict).toBe("not_proven");
    expect(r.evidence).toContain("did not draw a steady power");
  });
  it("needs three uses to say anything about a side", () => {
    expect(powerBand(base.slice(0, 2))).toBeNull();
    expect(powerBand(base)!.spreadPct).toBeLessThan(STEADY_SPREAD_PCT);
  });
});
