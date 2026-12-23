// The committed data files must hold everything the pages read: a missing field only shows as a crash in the browser.
import { describe, expect, it } from "vitest";
import { claimInverter, claimNightOnly, fromTable, judgeChange } from "@/lib/claims";
import { loadEarlier, loadHeldOut } from "@/lib/earlier";
import { onAllDays } from "@/lib/sample";

describe("published data files", () => {
  const e = loadEarlier()!;
  it("the 29-day summary can judge the sample house", () => {
    expect(e.record.hotter.verdict).toBeTruthy();
    expect(e.record.hourly.kwh).toHaveLength(24);
    const a = onAllDays({ uses: [] } as never, e);
    expect(claimNightOnly(a).evidence).toContain(`${e.pace.sharePct.night}%`);
    expect(claimInverter(a).verdict).toBeTruthy();
    // One entry a day at 08:00, each covering at least a week on both sides, with no use counts.
    expect(e.changes.length).toBeGreaterThan(10);
    expect(e.changes.every((c) => c.weekEachSide && c.daysBefore >= 7 && c.daysAfter >= 7 && c.at.endsWith(" 08:00"))).toBe(true);
    expect(JSON.stringify(e.changes)).not.toMatch(/uses/);
    expect(e.provable.filter((r) => r.windowId === "all" && r.metric === "avgW")).toHaveLength(4);
  });
  it("no day on the sample house gives a false True, whatever hour is picked", () => {
    for (let t = Date.parse("2026-11-20T00:00:00+08:00"); t < Date.parse("2026-12-26T00:00:00+08:00"); t += 3_600_000) {
      const r = judgeChange(fromTable(e.changes, t, e.days)!);
      expect(["not_proven", "too_early"]).toContain(r.verdict);
    }
  });
  it("20 Dec, noon: two days after is too early, not True", () => {
    const r = judgeChange(fromTable(e.changes, Date.parse("2026-12-20T12:00:00+08:00"), e.days)!);
    expect(r.verdict).toBe("too_early");
    expect(r.evidence).toContain("26 days before the change and 3 after");
  });
  it("a seller's 30% on 14 Dec is False, judged on more than a week each side", () => {
    const r = judgeChange(fromTable(e.changes, Date.parse("2026-12-14T08:00:00+08:00"), e.days)!, "avgW", 30);
    expect(r.verdict).toBe("false");
  });
  it("game rounds and both audits are there, and no private day is named", () => {
    expect(e.rounds).toHaveLength(5);
    expect(e.audit.totals.rows).toHaveLength(3);
    expect(loadHeldOut()!.audit.totals.all.comparisons).toBeGreaterThan(20);
    const { first, last } = e.days;
    const named = [...new Set(JSON.stringify({ ...e, changes: [] }).match(/2026-\d\d-\d\d/g))].filter((d) => d !== first && d !== last && d < "2026-12-19");
    expect(named).toEqual([]);
  });
});
