import { describe, expect, it } from "vitest";
import { savingValue, sebBand, sebBill, sebKwhToLowerBand, tnbBill } from "@/lib/tariff";

describe("SEB Tariff D", () => {
  it("charges the whole month at the band rate", () => {
    expect(sebBand(150).sen).toBe(18);
    expect(sebBand(151).sen).toBe(22);
    expect(sebBill(150, { sarawakDiscount: false }).totalRm).toBe(27);
    expect(sebBill(151, { sarawakDiscount: false }).totalRm).toBe(33.22);
  });
  it("matches the published 1,200 kWh example (RM386.88 before the 25% discount)", () => {
    expect(sebBill(1200, { sarawakDiscount: false }).totalRm).toBe(386.88);
  });
  it("applies the minimum charge and the 25% discount", () => {
    expect(sebBill(10, { sarawakDiscount: false }).totalRm).toBe(5);
    expect(sebBill(300).totalRm).toBe(56.25); // 300 × 25 sen = 75, minus 25 %
  });
  it("values a saving across a band edge correctly", () => {
    // 310 kWh is in the 27 sen band; saving 12 kWh drops all 298 kWh to 25 sen.
    const v = savingValue("seb-d", 310, 12, { sarawakDiscount: false });
    expect(v.crossesBand).toBe(true);
    expect(v.savedRm).toBe(r(310 * 0.27 - 298 * 0.25));
    // RM9.20 for 12 kWh: each saved kWh is worth ~3× the 25–27 sen unit price.
    expect(v.effectiveSenPerSavedKwh).toBe(76.67);
    expect(sebKwhToLowerBand(310)).toEqual({ kwh: 10, toSen: 25 });
    expect(sebKwhToLowerBand(120)).toBeNull();
  });
});

describe("TNB 2025", () => {
  it("matches the published 1,200 kWh April 2026 example (RM567.95)", () => {
    expect(tnbBill(1200, { afaSen: -0.47, tnbProtectionKwh: 600 }).totalRm).toBe(567.95);
  });
  it("waives AFA, retail and SST under the protection limit", () => {
    const b = tnbBill(400, { afaSen: 3.79, tnbProtectionKwh: 600 });
    // 400 × (27.03 + 4.55 + 12.85 − 17) sen = 109.72; KWTBB 1.6 % = 1.76
    expect(b.totalRm).toBe(111.48);
  });
});

function r(v: number) {
  return Math.round(v * 100) / 100;
}

import { allowedNumbers, checkNumbers, checkObject } from "@/lib/agent/guard";

describe("number guard", () => {
  const facts = { stepW: 899, share: [0.244, 0.287], kwh: 1.894, window: "Daytime (08:00–18:00)" };
  const ok = allowedNumbers(facts);
  it("accepts numbers from the facts, roundings, percentages of shares, times and small counts", () => {
    expect(checkNumbers("It draws about 899 W, 1.9 kWh, 24.4% of the time, between 08:00 and 18:00, on 2 days.", ok).ok).toBe(true);
  });
  it("rejects invented figures, also inside nested objects", () => {
    expect(checkNumbers("This saves RM 45 a month.", ok).unknown).toEqual(["45"]);
    expect(checkObject({ a: ["fine 899 W", { b: "costs 3,200 W" }] }, ok).unknown).toEqual(["3,200"]);
  });
});

import { flatBill, savingValue as sv2 } from "@/lib/tariff";

describe("flat landlord rate (room sub-meter)", () => {
  it("charges every kWh at the same price", () => {
    // October 2026 room bill: 102.6 kWh at 35 sen = RM35.91 (the landlord billed RM35.90).
    expect(flatBill(102.6, { flatSen: 35 }).totalRm).toBe(35.91);
    const v = sv2("flat", 102.6, 10, { flatSen: 35 });
    expect(v.savedRm).toBe(3.5);
    expect(v.effectiveSenPerSavedKwh).toBe(35);
    expect(v.crossesBand).toBe(false);
  });
});

import { checkSpec } from "@/lib/spec";

describe("spec check", () => {
  it("places the measured running power inside an inverter's range", () => {
    const c = checkSpec(
      { model: "X", source: "s", sourceUrl: "u", readBy: "r", inverter: true, ratedInputW: 1000, minInputW: 80, maxInputW: 1100, ratedCurrentA: null, coolingRatedBtuh: null, cspf: null, checkedOnLabel: false },
      899,
    );
    expect(c.withinRange).toBe(true);
    expect(c.shareOfMaxPct).toBe(82);
    expect(c.vsRatedPct).toBe(-10);
    expect(c.summary).toContain("working hard");
  });
});
