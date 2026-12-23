// How long must each block of the switchback test be? A small simulation, made before the test and before any data.
//
//   npx vite-node scripts/switchback-plan.ts
//
// The room is a one-heat-store model with an on/off thermostat. Its range comes from this meter's own 29 days (pauses of
// up to 45 minutes counted as one stay): the first run lasts 21 to 132 minutes, later runs 15 to 79 (median 24), pauses
// 11 to 39 (median 23). Everything else (how warm the room gets with the unit off, the thermostat's band, doors and
// people) is a guess, drawn wide. So the table compares designs; it does not predict the result.

import { rng } from "../src/lib/stats";
import { type Block, type Setting, type SwitchPlan, drawOrder, judgeSwitch } from "../src/lib/switchback";

const WATTS = 880;
type Room = { off: number; on: number; tau: number; band: number; drift: number; phase: number };

function drawRoom(u: () => number): Room {
  const between = (a: number, b: number) => a + (b - a) * u();
  const pause = between(12, 38); // minutes, at 24 °C
  const run = between(15, 60);
  const band = between(0.6, 1.5);
  const off = 24 + between(3.5, 8); // where the room settles with the unit off
  const tau = (pause * (off - 24)) / band;
  return { off, on: 24 - (tau * band) / run, tau, band, drift: between(0, 1.5), phase: between(0, 6.28) };
}

/** Average measured power of every block, one minute at a time. */
function simulate(plan: SwitchPlan, room: Room, u: () => number, real: boolean): Block[] {
  const out: Block[] = [];
  plan.order.forEach((order, s) => {
    let T = room.off - 0.5;
    let running = true;
    const total = plan.preRunMin + order.length * plan.blockMin;
    const watts = order.map(() => 0);
    for (let m = 0; m < total; m++) {
      const b = Math.floor((m - plan.preRunMin) / plan.blockMin);
      const setting: Setting = b < 0 ? order[0] : order[b];
      const target = real ? (setting === "low" ? plan.lowC : plan.highC) : (plan.lowC + plan.highC) / 2;
      if (T > target + room.band / 2) running = true;
      if (T < target - room.band / 2) running = false;
      const weather = room.drift * Math.sin(room.phase + s * 2 + m / 180);
      T += ((running ? room.on : room.off) + weather - T) / room.tau;
      if (u() < 1 / 60) T += 0.4 * u(); // a door, a few more people
      const inBlock = m - plan.preRunMin - b * plan.blockMin;
      if (b >= 0 && inBlock >= plan.washoutMin && running) watts[b] += WATTS;
    }
    order.forEach((setting, i) => out.push({ session: s, setting, watts: watts[i] / (plan.blockMin - plan.washoutMin) }));
  });
  return out;
}

/** The lasting difference: the same room left at each setting for two days. */
function lasting(room: Room, plan: SwitchPlan, u: () => number): number {
  const w = [plan.lowC, plan.highC].map((c) => {
    const p: SwitchPlan = { ...plan, lowC: c, highC: c, preRunMin: 600, blockMin: 2880, washoutMin: 0, order: [["low"]], maxInARow: 1 };
    return simulate(p, room, u, true)[0].watts as number;
  });
  return (1 - w[1] / w[0]) * 100;
}

const N = 1500;
const median = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];
console.log("settings | sessions x blocks | block | left out | hours | seen | seen when nothing differs | drop shown (median) | lasting drop (median)");
for (const [lowC, highC] of [[23, 25], [23, 26]])
  for (const [sessions, blocks, blockMin, washoutMin] of [[1, 6, 60, 15], [1, 8, 30, 10], [1, 8, 45, 15], [1, 8, 60, 15], [1, 10, 30, 10], [2, 4, 45, 15], [2, 4, 60, 15], [2, 4, 90, 45]]) {
    const plan: SwitchPlan = { lowC, highC, preRunMin: 60, blockMin, washoutMin, order: drawOrder(sessions, blocks, 1, 2), maxInARow: 2, minDropPct: 10, alpha: 0.05, minCoverage: 0.8, minBlocks: 3 };
    const u = rng(7);
    let seen = 0;
    let wrong = 0;
    const shown: number[] = [];
    const real: number[] = [];
    for (let k = 0; k < N; k++) {
      const room = drawRoom(u);
      const p = { ...plan, order: drawOrder(sessions, blocks, 1000 + k, 2) };
      const r = judgeSwitch(simulate(p, room, u, true), p);
      if (r.verdict === "seen") seen++;
      if (r.dropPct !== null) shown.push(r.dropPct);
      if (judgeSwitch(simulate(p, room, u, false), p).verdict === "seen") wrong++;
      if (k < 200) real.push(lasting(room, plan, u));
    }
    const hours = (sessions * (60 + blocks * blockMin)) / 60;
    console.log(`${lowC}/${highC} | ${sessions} x ${blocks} | ${blockMin} | ${washoutMin} | ${hours} | ${Math.round((seen / N) * 100)}% | ${((wrong / N) * 100).toFixed(1)}% | ${Math.round(median(shown))}% | ${Math.round(median(real))}%`);
  }
