// The committed data files must hold everything the pages read: a missing field only shows as a crash in the browser.
import { describe, expect, it } from "vitest";
import { claimInverter, claimNightOnly } from "@/lib/claims";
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
    expect(e.changes.length).toBeGreaterThan(24);
    expect(e.changes.every((c) => c.at >= "2026-12-19 08:00" && c.at.endsWith(":00"))).toBe(true);
    expect(e.provable.filter((r) => r.windowId === "all" && r.metric === "avgW")).toHaveLength(4);
  });
  it("game rounds and both audits are there, and no private day is named", () => {
    expect(e.rounds).toHaveLength(5);
    expect(e.audit.totals.rows).toHaveLength(3);
    expect(loadHeldOut()!.audit.totals.all.comparisons).toBeGreaterThan(20);
    const { first, last } = e.days;
    const named = [...new Set(JSON.stringify(e).match(/2026-\d\d-\d\d/g))].filter((d) => d !== first && d !== last && d < "2026-12-19");
    expect(named).toEqual([]);
  });
});
