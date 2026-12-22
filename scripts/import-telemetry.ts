// Convert GridGuard daily telemetry exports (Google Sheet → CSV) into the compact
// `timestamp,active_power` files the app reads, one file per meter day (08:00 → 08:00 MYT).
//
//   npx vite-node scripts/import-telemetry.ts -- [--private | --recent] <export.csv> [...]
//
// Files go to data/telemetry/ (published) or, with --private, data/private/ (git-ignored).
// Only the time and the power are kept; device ids and diagnostics are dropped.

import fs from "node:fs";
import path from "node:path";
import { meterDay } from "../src/lib/days";
import { type Reading, parseReadingsCsv, toCompactCsv } from "../src/lib/readings";

const args = process.argv.slice(2).filter((a) => a !== "--");
const isPrivate = args.includes("--private");
// --recent: the days shown on the page; kept private too (only hourly totals are published, see export-public.ts).
const isRecent = args.includes("--recent");
const files = args.filter((a) => !a.startsWith("--"));
if (files.length === 0) {
  console.error("usage: import-telemetry.ts [--private] <export.csv> [...]");
  process.exit(1);
}
const outDir = path.join(__dirname, "..", "data", isRecent ? "private/recent" : isPrivate ? "private" : "telemetry");
fs.mkdirSync(outDir, { recursive: true });

const byDay = new Map<string, Reading[]>();
for (const f of files) {
  for (const r of parseReadingsCsv(fs.readFileSync(f, "utf8"))) {
    const d = meterDay(r.t);
    if (!byDay.has(d)) byDay.set(d, []);
    byDay.get(d)!.push(r);
  }
}
for (const [day, incoming] of [...byDay.entries()].sort()) {
  const file = path.join(outDir, `${day}.csv`);
  const existing = fs.existsSync(file) ? parseReadingsCsv(fs.readFileSync(file, "utf8")) : [];
  const merged = new Map<number, Reading>();
  for (const r of [...existing, ...incoming]) merged.set(r.t, r);
  const rows = [...merged.values()].sort((a, b) => a.t - b.t);
  fs.writeFileSync(file, toCompactCsv(rows));
  console.log(`${path.relative(process.cwd(), file)}: ${rows.length} readings`);
}
