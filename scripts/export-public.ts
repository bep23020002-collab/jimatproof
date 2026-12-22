// Build the published data from the private 10-second readings, for the housemates' privacy:
// nothing published shows a use time finer than the hour.
//
//   npx vite-node scripts/export-public.ts
//
// Reads data/private/recent/*.csv (the days shown on the page; git-ignored) and writes:
//   data/public/state.json   the page's state, every use time rounded to the hour, day charts hourly
//   data/public/sample.json  the /try sample house: analysis and hourly day charts
//   data/public/hourly/*.csv hourly totals per meter day (hour start, average W, kWh, share of the hour with
//                            readings); hours with no readings are blank and unfinished hours are left out

import fs from "node:fs";
import path from "node:path";

const root = path.join(__dirname, "..");
process.env.JIMAT_TELEMETRY_DIR = path.join(root, "data", "private", "recent");

const { analyse } = await import("../src/lib/claims");
const { coarsenDeep, hourlySeries } = await import("../src/lib/coarsen");
const { loadMeterData, loadWeather } = await import("../src/lib/data");
const { energy, localTime } = await import("../src/lib/readings");
const { series } = await import("../src/lib/series");
const { detectRuns } = await import("../src/lib/sessions");
const { getState } = await import("../src/lib/state");

const out = path.join(root, "data", "public");
fs.mkdirSync(path.join(out, "hourly"), { recursive: true });

// 1. Page state.
const state = getState();
const pub = coarsenDeep({
  ...state,
  series: state.series.map(hourlySeries),
  writable: false,
  hourlyOnly: true,
  files: state.files.map((f) => ({ ...f, readings: 24 })),
});
fs.writeFileSync(path.join(out, "state.json"), `${JSON.stringify(pub)}\n`);

// 2. /try sample house.
const { readings, files } = loadMeterData();
const weather = loadWeather();
const a = analyse(readings, weather);
const strips = series(readings, detectRuns(readings), a.days.map((d) => d.day)).map(hourlySeries);
const sample = coarsenDeep({
  days: files.map((f) => f.day),
  analysis: { ...a, readings: 0 },
  strips,
  note: "Precomputed from the private 10-second readings; every use time is rounded to the hour.",
});
fs.writeFileSync(path.join(out, "sample.json"), `${JSON.stringify(sample)}\n`);

// 3. Hourly totals.
for (const f of files) {
  const rows = ["hour_start,avg_w,kwh,readings_share"];
  for (let h = 0; h < 24; h++) {
    const from = localTime(f.day, 8 + h);
    if (from + 3_600_000 > Date.now()) break; // hours that have not finished yet are not listed
    const e = energy(readings, from, from + 3_600_000);
    const local = new Date(from + 8 * 3_600_000).toISOString().slice(0, 13).replace("T", " ");
    // An hour with no readings is left blank, not written as 0.
    rows.push(e.coverage > 0 ? `${local}:00,${Math.round((e.kwh * 1000) / e.coverage)},${e.kwh.toFixed(3)},${e.coverage.toFixed(2)}` : `${local}:00,,,0.00`);
  }
  fs.writeFileSync(path.join(out, "hourly", `${f.day}.csv`), `${rows.join("\n")}\n`);
}
console.log(`state.json, sample.json and ${files.length} hourly files written`);
