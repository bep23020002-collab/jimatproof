// Print what the deterministic tools see in the meter data (no LLM).
//   JIMAT_INCLUDE_PRIVATE=1 npx vite-node scripts/analyze.ts

import { loadMeterData } from "../src/lib/data";
import { dayStats } from "../src/lib/days";
import { localHour } from "../src/lib/readings";
import { detectRuns, groupSessions, signature, standbyW } from "../src/lib/sessions";

const { readings, files } = loadMeterData();
console.log("files", files);
const runs = detectRuns(readings);
const sessions = groupSessions(runs);
const sig = signature(readings, runs, sessions, localHour);
console.log("signature", sig);
const fmt = (t: number) => new Date(t + 8 * 3_600_000).toISOString().slice(5, 16).replace("T", " ");
for (const s of sessions) console.log(`session ${fmt(s.start)} → ${fmt(s.end).slice(6)}  ${s.minutes} min, on ${s.onMinutes} min, ${s.runs} runs, ${s.kwh} kWh, ${s.meanOnW} W`);
for (const d of dayStats(readings, runs, standbyW(readings))) console.log(d.day, JSON.stringify(d.windows));
