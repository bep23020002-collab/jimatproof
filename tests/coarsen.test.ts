import { describe, expect, it } from "vitest";
import { coarsenDeep, coarsenText, hasMinuteTimes, hourlySeries } from "@/lib/coarsen";

describe("privacy coarsening (published build)", () => {
  it("rounds times of day to the hour and widens ranges", () => {
    expect(coarsenText("Dec 9 (09:12–09:47, 0.4 kWh)")).toBe("Dec 9 (09:00–10:00, 0.4 kWh)");
    expect(coarsenText("2026-01-05 09:12")).toBe("2026-01-05 09:00");
    expect(coarsenText("ends 09:12", true)).toBe("ends 10:00");
    expect(coarsenText("from 08:00 to 18:00")).toBe("from 08:00 to 18:00");
  });
  it("leaves ISO action timestamps alone", () => {
    expect(coarsenText("2026-12-21T13:51:48.974Z")).toBe("2026-12-21T13:51:48.974Z");
    expect(hasMinuteTimes("2026-12-21T13:51:48.974Z")).toBe(false);
    expect(hasMinuteTimes("used 09:12–09:47")).toBe(true);
  });
  it("rounds numeric use times and ids", () => {
    const t = Date.parse("2026-01-05T01:12:30Z");
    const out = coarsenDeep({ id: "2026-01-05T01:12:30.000Z", start: t, end: t + 20 * 60_000, minutes: 20 });
    expect(out.id).toBe("2026-01-05T01:00:00.000Z");
    expect(out.start).toBe(Date.parse("2026-01-05T01:00:00Z"));
    expect(out.end).toBe(Date.parse("2026-01-05T02:00:00Z"));
    expect(out.minutes).toBe(20);
  });
  it("turns a day series into hourly averages and whole-hour run blocks", () => {
    const points = Array.from({ length: 720 }, (_, i) => (i >= 30 && i < 45 ? 900 : 4));
    const s = hourlySeries({ day: "2026-12-21", points, runs: [{ from: 62, to: 88, w: 900 }], until: 1440 });
    expect(s.points[30]).toBe(s.points[59]);
    expect(s.points[30]).toBe(Math.round((15 * 900 + 15 * 4) / 30));
    expect(s.runs).toEqual([{ from: 60, to: 120, w: 900 }]);
  });
});
