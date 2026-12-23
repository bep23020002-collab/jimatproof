// A short controlled test: switch the air conditioner back and forth between two set temperatures on a fixed
// timetable, and ask whether the meter can tell the two apart. Going back and forth lets the weather and the time of
// day fall on both settings. It sits outside the one-week rule: it says something about one unit on those hours only.
//
// What is compared is the average power over the whole measured part of a block, pauses included, whatever their length.
// (Power per use, the measure used everywhere else, starts a new use after a pause of 20 minutes and so loses the long
// pauses a warmer setting makes.)
//
// The first minutes of every block are left out: after a switch the room is still warming up or cooling down to the new
// setting, and that is stored cold, not saving. Even so, a short test overstates or understates the size, so the size is
// reported as "in these hours" and never as a saving.
//
// The order of the settings was drawn at random (balanced within each session) before the test. The luck check asks how
// often another order from the same draw would have given a difference this large by chance.

import { type Reading, energy } from "./readings";
import { rng } from "./stats";

export type Setting = "low" | "high";

export interface SwitchPlan {
  lowC: number;
  highC: number;
  /** Minutes at the first setting before the first block, so that the room is already cool. Not counted. */
  preRunMin: number;
  blockMin: number;
  /** Minutes left out at the start of every block. */
  washoutMin: number;
  /** One list per session. */
  order: Setting[][];
  /** The draw only allowed this many blocks in a row at one setting, so that a drifting afternoon falls on both. */
  maxInARow: number;
  /** Smallest drop that counts, percent, and the luck limit. The same as everywhere else in JimatProof. */
  minDropPct: number;
  alpha: number;
  /** A block needs this share of its measured part covered by readings, and each setting this many good blocks. */
  minCoverage: number;
  minBlocks: number;
}

export interface Block {
  session: number;
  setting: Setting;
  /** Average power above standby in the measured part. Null when the meter missed too much of it. */
  watts: number | null;
}

export type SwitchVerdict = "seen" | "not_seen" | "not_enough";

export interface SwitchResult {
  verdict: SwitchVerdict;
  lowW: number | null;
  highW: number | null;
  /** How much less power at the warmer setting, percent (negative: more). */
  dropPct: number | null;
  /** Share of the possible orders that would show a difference at least this large. */
  p: number | null;
  orders: number;
  goodBlocks: { low: number; high: number };
}

/** Every order with as many low as high blocks in a session and no setting more than `maxInARow` times running. */
export function balancedOrders(blocks: number, maxInARow = blocks): Setting[][] {
  const out: Setting[][] = [];
  for (let bits = 0; bits < 1 << blocks; bits++) {
    const o = Array.from({ length: blocks }, (_, i): Setting => ((bits >> i) & 1 ? "high" : "low"));
    const longest = o.reduce((n, x, i) => ({ run: i && x === o[i - 1] ? n.run + 1 : 1, max: Math.max(n.max, i && x === o[i - 1] ? n.run + 1 : 1) }), { run: 0, max: 0 }).max;
    if (o.filter((x) => x === "high").length * 2 === blocks && longest <= maxInARow) out.push(o);
  }
  return out;
}

/** Every combination of balanced orders over the sessions: what the draw could have given. */
export function possibleOrders(sessions: number, blocks: number, maxInARow = blocks): Setting[][][] {
  let out: Setting[][][] = [[]];
  for (let s = 0; s < sessions; s++) out = out.flatMap((head) => balancedOrders(blocks, maxInARow).map((o) => [...head, o]));
  return out;
}

/** The order for the test, drawn once from a fixed seed so that nobody picks it by hand. */
export function drawOrder(sessions: number, blocks: number, seed: number, maxInARow = blocks): Setting[][] {
  const all = possibleOrders(sessions, blocks, maxInARow);
  return all[Math.floor(rng(seed)() * all.length)];
}

/**
 * The test as fixed before any reading was taken (docs/switchback-plan.md says why). Nothing here may change once the
 * first block has begun; scripts/switchback.ts checks that against the git history.
 */
export const PLAN: SwitchPlan = {
  lowC: 23,
  highC: 26,
  preRunMin: 60,
  blockMin: 30,
  washoutMin: 10,
  order: drawOrder(1, 10, 20261224, 2),
  maxInARow: 2,
  minDropPct: 10,
  alpha: 0.05,
  minCoverage: 0.8,
  minBlocks: 4,
};

/** What the page shows once the test has been run. No clock times: only the order of the blocks. */
export interface SwitchReport {
  /** Commit that fixed the plan, and that it is older than the first block. */
  planCommit: string;
  month: string;
  plan: SwitchPlan;
  blocks: { setting: Setting; watts: number | null; why?: string }[];
  result: SwitchResult;
}

const avg = (v: number[]) => v.reduce((x, y) => x + y, 0) / v.length;

export function judgeSwitch(blocks: Block[], plan: SwitchPlan): SwitchResult {
  const possible = possibleOrders(plan.order.length, plan.order[0].length, plan.maxInARow).map((o) => o.flat());
  // Position in the timetable: a missing block keeps its place, so the other blocks keep their labels.
  const w = blocks.map((b) => b.watts);
  const diff = (labels: Setting[]) => {
    const low = w.filter((x, i): x is number => x !== null && labels[i] === "low");
    const high = w.filter((x, i): x is number => x !== null && labels[i] === "high");
    return low.length && high.length ? avg(low) - avg(high) : null;
  };
  const actual = blocks.map((b) => b.setting);
  const good = { low: blocks.filter((b) => b.setting === "low" && b.watts !== null).length, high: blocks.filter((b) => b.setting === "high" && b.watts !== null).length };
  const observed = diff(actual);
  if (blocks.length !== plan.order.flat().length || good.low < plan.minBlocks || good.high < plan.minBlocks || observed === null)
    return { verdict: "not_enough", lowW: null, highW: null, dropPct: null, p: null, orders: possible.length, goodBlocks: good };
  const lowW = avg(blocks.filter((b) => b.setting === "low" && b.watts !== null).map((b) => b.watts as number));
  const highW = avg(blocks.filter((b) => b.setting === "high" && b.watts !== null).map((b) => b.watts as number));
  const others = possible.map(diff).filter((d): d is number => d !== null);
  const p = others.filter((d) => d >= observed - 1e-9).length / others.length;
  const dropPct = lowW > 0 ? ((lowW - highW) / lowW) * 100 : 0;
  return {
    verdict: p < plan.alpha && dropPct >= plan.minDropPct ? "seen" : "not_seen",
    lowW: Math.round(lowW),
    highW: Math.round(highW),
    dropPct: Math.round(dropPct * 10) / 10,
    p: Math.round(p * 1000) / 1000,
    orders: possible.length,
    goodBlocks: good,
  };
}

/** Average power in the measured part of each block. `starts` = when each session's first block began (after the pre-run). */
export function blocksFrom(readings: Reading[], starts: number[], plan: SwitchPlan, standbyW: number): Block[] {
  const min = 60_000;
  return plan.order.flatMap((order, s) =>
    order.map((setting, i): Block => {
      const from = starts[s] === undefined ? Number.NaN : starts[s] + (i * plan.blockMin + plan.washoutMin) * min;
      const to = from + (plan.blockMin - plan.washoutMin) * min;
      if (!Number.isFinite(from)) return { session: s, setting, watts: null };
      const e = energy(readings, from, to, { aboveW: standbyW });
      return { session: s, setting, watts: e.coverage >= plan.minCoverage && e.coveredHours > 0 ? Math.round((e.kwh * 1000) / e.coveredHours) : null };
    }),
  );
}
