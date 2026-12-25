// The front-page game "can you sell a plug that does nothing?": how much less the meter's total was in every 3 days
// than in the 3 days before (the same comparisons as the audit in audit.ts).
// Writes data/seller-game.json: whole percentages, sorted by size, so the order says nothing about the dates, and for each one a rough
// clue the player sees: how the hours the air conditioner ran changed, in fifths of the longest 3 days (minus: ran less). No hours.
// A simulated-annealing attack on that list found many different exact fits, none of them like the real days.
//
//   npx vite-node scripts/seller-game.ts   (with the recent private readings: JIMAT_TELEMETRY_DIR)

import fs from "node:fs";
import path from "node:path";
import { PLAIN_CUT, pctLess } from "../src/lib/audit";
import { analyse, changeFacts, judgeChange } from "../src/lib/claims";
import { loadMeterData, loadWeather } from "../src/lib/data";
import { localTime } from "../src/lib/readings";

const { readings } = loadMeterData({ includePrivate: true });
const a = analyse(readings, loadWeather());
const all = a.days.map((d) => d.day);
const kwh = new Map(a.days.filter((d) => d.windows.all.coverage >= 0.8).map((d) => [d.day, d.windows.all.applianceKwh]));
/** Whole percent, without letting a 9.6% look like the 10% that counts as a saving. */
const whole = (p: number) => (p < PLAIN_CUT && Math.round(p) >= PLAIN_CUT ? PLAIN_CUT - 1 : Math.round(p));

const DAYS = 3;
/** Days with readings that a side needs, as in the audit. */
const NEED = 2;
const threeDays: { pct: number; before: number; after: number }[] = [];
const hours = new Map<string, number>();
for (const u of a.uses) hours.set(u.day, (hours.get(u.day) ?? 0) + u.onMinutes / 60);
const mean = (xs: number[]) => xs.reduce((x, y) => x + y, 0) / xs.length;
for (let i = DAYS; i + DAYS <= all.length; i++) {
  const pick = (from: number) => all.slice(from, from + DAYS).filter((d) => kwh.has(d)).map((d) => kwh.get(d)!);
  const before = pick(i - DAYS);
  const after = pick(i);
  if (before.length < NEED || after.length < NEED) continue;
  const pct = whole(pctLess(before, after));
  const near = new Set(all.slice(i - DAYS, i + DAYS));
  // The stamp in the game is what JimatProof really answers to that claim, given only these days.
  const { verdict } = judgeChange(changeFacts(a.uses.filter((u) => near.has(u.day)), localTime(all[i], 8)), "avgW", Math.max(PLAIN_CUT, pct));
  if (verdict !== "too_early") throw new Error("a 3-day comparison was judged");
  const ran = (from: number) => mean(all.slice(from, from + DAYS).filter((d) => kwh.has(d)).map((d) => hours.get(d) ?? 0));
  threeDays.push({ pct, before: ran(i - DAYS), after: ran(i) });
}
threeDays.sort((x, y) => x.pct - y.pct);
const longest = Math.max(...threeDays.flatMap((t) => [t.before, t.after]));
const fifths = (h: number) => Math.max(1, Math.round((h / longest) * 5));
const out = {
  note: "29 days with no change on record. How much less each 3 days used than the 3 days before, in percent (minus: more). Sorted by size, no dates. ran: how much longer the air conditioner ran in those 3 days, in fifths of the longest 3 days (minus: ran less).",
  threeDays: threeDays.map((t) => t.pct),
  ran: threeDays.map((t) => fifths(t.after) - fifths(t.before)),
};
fs.writeFileSync(path.join(__dirname, "..", "data", "seller-game.json"), `${JSON.stringify(out)}\n`);
console.log(JSON.stringify(out));
