// Server-side loading of meter files. The public build has no raw readings: it serves the
// precomputed, hour-coarsened state in data/public/ (see scripts/export-public.ts).
// data/private/ (git-ignored) is added only when JIMAT_INCLUDE_PRIVATE=1, for local work.

import fs from "node:fs";
import path from "node:path";
import { type Reading, parseReadingsCsv } from "./readings";
import type { WeatherData } from "./weather";

const ROOT = path.join(process.cwd(), "data");

export interface MeterData {
  readings: Reading[];
  files: { day: string; readings: number; published: boolean }[];
}

export function loadMeterData(opts: { includePrivate?: boolean } = {}): MeterData {
  const includePrivate = opts.includePrivate ?? process.env.JIMAT_INCLUDE_PRIVATE === "1";
  // JIMAT_TELEMETRY_DIR lets the export script read the private 10-second files of the recent days.
  const dirs: [string, boolean][] = [[process.env.JIMAT_TELEMETRY_DIR ?? path.join(ROOT, "telemetry"), true]];
  if (includePrivate) dirs.push([path.join(ROOT, "private"), false]);
  const byT = new Map<number, Reading>();
  const files: MeterData["files"] = [];
  for (const [dir, published] of dirs) {
    if (!fs.existsSync(dir)) continue;
    for (const name of fs.readdirSync(dir).filter((f) => /^\d{4}-\d{2}-\d{2}\.csv$/.test(f)).sort()) {
      const rs = parseReadingsCsv(fs.readFileSync(path.join(dir, name), "utf8"));
      for (const r of rs) byT.set(r.t, r);
      files.push({ day: name.slice(0, 10), readings: rs.length, published });
    }
  }
  files.sort((a, b) => a.day.localeCompare(b.day));
  return { readings: [...byT.values()].sort((a, b) => a.t - b.t), files };
}

export function loadWeather(): WeatherData | null {
  const file = path.join(ROOT, "weather.json");
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, "utf8")) as WeatherData;
}
