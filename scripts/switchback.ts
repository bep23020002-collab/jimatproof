// Work out the switchback test from the meter's readings and write only the blocks and the verdict.
//
//   npx vite-node scripts/switchback.ts            (needs the readings of that day in data/private/)
//
// data/private/switchback-log.json, kept private because it has clock times:
//   { "firstBlockAt": ["2026-12-25T11:00:00+08:00"], "dropped": [{ "block": 3, "why": "changed 8 minutes late" }] }
// firstBlockAt is when the 60 minutes at the first setting were over. Blocks are counted from 1.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { loadMeterData } from "../src/lib/data";
import { standbyW } from "../src/lib/sessions";
import { PLAN, type SwitchReport, blocksFrom, judgeSwitch } from "../src/lib/switchback";

const root = path.join(__dirname, "..");
const log = JSON.parse(fs.readFileSync(path.join(root, "data", "private", "switchback-log.json"), "utf8")) as { firstBlockAt: string[]; dropped?: { block: number; why: string }[] };
const starts = log.firstBlockAt.map((t) => Date.parse(t));
if (starts.length !== PLAN.order.length || starts.some((t) => !Number.isFinite(t))) throw new Error("firstBlockAt must have one valid time per session.");

// The plan and the analysis must be older than the first block, and unchanged since.
const fixed = ["docs/switchback-plan.md", "src/lib/switchback.ts"];
// PLAN_REPO: check another checkout, so that the commit shown on the page is the one in the public repository.
const git = (...a: string[]) => execFileSync("git", a, { cwd: process.env.PLAN_REPO ?? root, encoding: "utf8" }).trim();
if (git("status", "--porcelain", "--", ...fixed)) throw new Error("The plan or the analysis has uncommitted changes.");
const [planCommit, when] = git("log", "-1", "--format=%h %cI", "--", ...fixed).split(" ");
if (Date.parse(when) >= Math.min(...starts)) throw new Error(`The plan or the analysis was changed (${when}) after the first block began.`);

const { readings } = loadMeterData({ includePrivate: true });
const dropped = new Map((log.dropped ?? []).map((d) => [d.block, d.why]));
const blocks = blocksFrom(readings, starts, PLAN, standbyW(readings)).map((b, i) => {
  const why = dropped.get(i + 1) ?? (b.watts === null ? "the meter was offline for more than a fifth of it" : undefined);
  return { ...b, watts: why ? null : b.watts, why };
});
const report: SwitchReport = {
  planCommit,
  month: new Date(starts[0] + 8 * 3_600_000).toLocaleString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }),
  plan: PLAN,
  blocks: blocks.map(({ setting, watts, why }) => ({ setting, watts, ...(why ? { why } : {}) })),
  result: judgeSwitch(blocks, PLAN),
};
fs.writeFileSync(path.join(root, "data", "switchback.json"), `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 1));
