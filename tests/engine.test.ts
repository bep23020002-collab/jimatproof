import { describe, expect, it } from "vitest";
import { dayStats, meterDay } from "@/lib/days";
import { verify } from "@/lib/mv";
import { type Reading, energy, localDate, localHour, localTime, parseReadingsCsv } from "@/lib/readings";
import { detectRuns, groupSessions, signature, standbyW } from "@/lib/sessions";

/** Readings every 10 s from `from` for `minutes`, at `w` watts. */
function flat(from: number, minutes: number, w: number): Reading[] {
  const out: Reading[] = [];
  for (let t = from; t < from + minutes * 60_000; t += 10_000) out.push({ t, w });
  return out;
}

describe("time helpers (Malaysia, UTC+8)", () => {
  it("converts local wall-clock times", () => {
    const t = localTime("2026-12-21", 8);
    expect(new Date(t).toISOString()).toBe("2026-12-21T00:00:00.000Z");
    expect(localHour(t)).toBe(8);
    expect(localDate(localTime("2026-12-21", 23.5))).toBe("2026-12-21");
    expect(localDate(localTime("2026-12-21", 24.5))).toBe("2026-12-22");
  });
  it("puts 01:00 into the previous meter day", () => {
    expect(meterDay(localTime("2026-12-22", 1))).toBe("2026-12-21");
    expect(meterDay(localTime("2026-12-22", 8))).toBe("2026-12-22");
  });
});

describe("parseReadingsCsv", () => {
  it("reads the GridGuard Google Sheet export", () => {
    const csv =
      "id,device_id,timestamp,rms_current,voltage,active_power\n" +
      "1,FYP-ESP32-001,2026-12-21T08:00:13.374+08:00,0.03,236,4.2\n" +
      "2,FYP-ESP32-001,2026-12-21T08:00:03.506+08:00,0.029,235,4.1\n" +
      "3,FYP-ESP32-001,not-a-time,0.03,236,4.2\n";
    const r = parseReadingsCsv(csv);
    expect(r).toHaveLength(2);
    expect(r[0].w).toBe(4.1);
    expect(r[0].t).toBe(Date.parse("2026-12-21T00:00:03.506Z"));
  });
  it("reads the compact format and rejects files without power", () => {
    expect(parseReadingsCsv("timestamp,active_power\n2026-12-21T00:00:00Z,900\n")).toEqual([
      { t: Date.parse("2026-12-21T00:00:00Z"), w: 900 },
    ]);
    expect(() => parseReadingsCsv("timestamp,voltage\n1,2\n")).toThrow();
  });
});

describe("energy", () => {
  const t0 = localTime("2026-12-21", 20);
  it("integrates 900 W for one hour to 0.9 kWh", () => {
    const e = energy(flat(t0, 60, 900), t0, t0 + 3_600_000);
    expect(e.kwh).toBeCloseTo(0.9, 3);
    expect(e.coverage).toBeCloseTo(1, 3);
  });
  it("does not fill data gaps", () => {
    const rs = [...flat(t0, 30, 900), ...flat(t0 + 45 * 60_000, 15, 900)];
    const e = energy(rs, t0, t0 + 3_600_000);
    expect(e.kwh).toBeCloseTo(0.675, 2);
    expect(e.coverage).toBeCloseTo(0.75, 2);
  });
  it("counts only the part above standby when asked", () => {
    const e = energy(flat(t0, 60, 904), t0, t0 + 3_600_000, { aboveW: 4 });
    expect(e.kwh).toBeCloseTo(0.9, 3);
  });
});

describe("runs and sessions", () => {
  const t0 = localTime("2026-12-21", 22);
  // standby, then an air conditioner cycling: 40 min on, 10 min off, 30 min on, then off for good
  const rs = [
    ...flat(t0 - 60 * 60_000, 60, 4),
    ...flat(t0, 40, 880),
    ...flat(t0 + 40 * 60_000, 10, 4),
    ...flat(t0 + 50 * 60_000, 30, 860),
    ...flat(t0 + 80 * 60_000, 120, 4),
  ];
  const runs = detectRuns(rs);
  it("finds each compressor run", () => {
    expect(standbyW(rs)).toBe(4);
    expect(runs).toHaveLength(2);
    expect(runs[0].minutes).toBeCloseTo(40, 0);
    expect(runs[0].medianW).toBe(880);
  });
  it("groups cycling into one session", () => {
    const s = groupSessions(runs);
    expect(s).toHaveLength(1);
    expect(s[0].runs).toBe(2);
    expect(s[0].onMinutes).toBeCloseTo(70, 0);
    expect(s[0].kwh).toBeCloseTo(0.88 * (40 / 60) + 0.86 * 0.5, 2);
  });
  it("summarises the appliance signature", () => {
    const sig = signature(rs, runs, groupSessions(runs), localHour);
    expect(sig.stepW).toBe(866);
    expect(sig.medianPauseMin).toBeCloseTo(10, 0);
    expect(sig.hourShare[7]).toBeGreaterThan(0.5); // 21:00–24:00 block
  });
  it("ignores short blips and survives sample dropouts", () => {
    const blip = [...flat(t0, 60, 4), ...flat(t0 + 60 * 60_000, 1, 1500), ...flat(t0 + 61 * 60_000, 60, 4)];
    expect(detectRuns(blip)).toHaveLength(0);
    const dropout = [...flat(t0, 20, 900), ...flat(t0 + 21 * 60_000, 20, 900), ...flat(t0 + 41 * 60_000, 30, 4)];
    expect(detectRuns(dropout)).toHaveLength(1);
  });
});

/** A synthetic meter day: standby all day plus `nightHours` of 900 W from 23:00. */
function day(date: string, nightHours: number): Reading[] {
  const start = localTime(date, 8);
  const rs = flat(start, 15 * 60, 4);
  const night = localTime(date, 23);
  rs.push(...flat(night, nightHours * 60, 900));
  rs.push(...flat(night + nightHours * 3_600_000, (9 - nightHours) * 60, 4));
  return rs;
}

describe("verify (M&V)", () => {
  const before = ["2026-12-19", "2026-12-20", "2026-12-21", "2026-12-22"];
  const nights = [3, 3.5, 2.8, 3.2];
  function build(after: number[]) {
    const rs: Reading[] = [];
    before.forEach((d, i) => rs.push(...day(d, nights[i])));
    after.forEach((h, i) => rs.push(...day(`2026-12-2${3 + i}`, h)));
    const runs = detectRuns(rs);
    return dayStats(rs, runs, standbyW(rs));
  }
  it("verifies a change that held on every night", () => {
    const r = verify(build([1, 1.2]), { actionDay: "2026-12-23", windowId: "night", metric: "applianceKwh" });
    expect(r.baseline.n).toBe(4);
    expect(r.reporting.days.map((d) => d.verdict)).toEqual(["saved", "saved"]);
    expect(r.overall).toBe("verified");
    expect(r.measuredSavingPerDay).toBeGreaterThan(1.7);
  });
  it("reports honestly when the habit came back", () => {
    const r = verify(build([1, 3.3]), { actionDay: "2026-12-23", windowId: "night", metric: "applianceKwh" });
    expect(r.reporting.days.map((d) => d.verdict)).toEqual(["saved", "not_saved"]);
    expect(r.overall).toBe("partly");
  });
  it("does not claim a saving inside normal variation", () => {
    const r = verify(build([2.8, 2.9]), { actionDay: "2026-12-23", windowId: "night", metric: "onHours" });
    expect(r.overall).toBe("not_verified");
  });
  it("waits when there is no data after the change", () => {
    const r = verify(build([]), { actionDay: "2026-12-23", windowId: "night", metric: "applianceKwh" });
    expect(r.overall).toBe("waiting");
  });
  it("is inconclusive with fewer than two normal days", () => {
    const rs = [...day("2026-12-22", 3), ...day("2026-12-23", 1)];
    const stats = dayStats(rs, detectRuns(rs), 4);
    const r = verify(stats, { actionDay: "2026-12-23", windowId: "night", metric: "applianceKwh" });
    expect(r.overall).toBe("inconclusive");
    expect(r.reporting.days[0].verdict).toBe("not_judged");
    expect(r.threshold).toBeNull();
  });
});

import { actionDays } from "@/lib/experiment";

describe("actionDays", () => {
  it("starts measuring the same day when the change is made before the window", () => {
    expect(actionDays("2026-12-23T07:00:00+08:00", "day")).toEqual({ actionDay: "2026-12-23", transitionDay: null });
    expect(actionDays("2026-12-23T09:00:00+08:00", "evening")).toEqual({ actionDay: "2026-12-23", transitionDay: null });
  });
  it("leaves out a day when the change is made inside its window", () => {
    expect(actionDays("2026-12-23T12:00:00+08:00", "day")).toEqual({ actionDay: "2026-12-24", transitionDay: "2026-12-23" });
  });
  it("keeps the day as normal when the change is made after its window", () => {
    expect(actionDays("2026-12-23T20:00:00+08:00", "day")).toEqual({ actionDay: "2026-12-24", transitionDay: null });
  });
});

import { findColumns, parseReadingsCsv as parseAny } from "@/lib/readings";

describe("CSV files from other meters", () => {
  const rows = (head: string, sep = ",") => `${head}\n2026-12-20T08:00:00+08:00${sep}120${sep}0.9\n2026-12-20T08:01:00+08:00${sep}130${sep}0.9`;
  it.each(["timestamp,active_power,pf", "Time,Power (W),PF", "time,power,factor", "timestamp,apower,pf", "Date Time,Watts,PF", "\uFEFFtimestamp,power_w,x"])("reads %s", (head) => {
    expect(parseAny(rows(head)).map((r) => r.w)).toEqual([120, 130]);
  });
  it("reads kW, semicolons and unix seconds", () => {
    expect(parseAny("time,Power (kW)\n1766188800,0.12\n1766188860,0.13").map((r) => Math.round(r.w))).toEqual([120, 130]);
    expect(parseAny("time;power\n2026-12-20T08:00:00+08:00;120,5").map((r) => r.w)).toEqual([120.5]);
  });
  it("never takes a power factor, an energy or a price column for power", () => {
    expect(findColumns(["time", "power factor", "energy kWh", "power"]).wi).toBe(3);
    expect(() => findColumns(["time", "power_factor", "kwh"])).toThrow(/power column/);
  });
});
