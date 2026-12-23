// The unchanged rules on air conditioners that are not mine, from a public dataset anyone can download:
// CU-BEMS, a seven-storey office building in Bangkok. Pipattanasomporn et al., "CU-BEMS, smart building electricity
// consumption and indoor environmental sensor datasets", Scientific Data 7, 241 (2020).
// Data: https://doi.org/10.6084/m9.figshare.11726517.v6, licence CC BY 4.0.
//
//   mkdir -p data/external
//   curl -L -o data/external/2018Floor7.csv https://ndownloader.figshare.com/files/21350145     (34.5 MB)
//   npx vite-node scripts/public-dataset.ts data/external/2018Floor7.csv            every unit, then the summary
//   npx vite-node scripts/public-dataset.ts data/external/2018Floor7.csv z1_AC1     one unit only (to run them side by side)
//
// Written down before the file was downloaded or opened. The commit that adds this script has no result in it.
//  - File: 2018Floor7.csv (1 July to 31 December 2018, one reading a minute), the floor the dataset's paper validates.
//    Every column named like z1_AC1(kW) is one air-conditioning unit, and every unit is reported, whatever comes out.
//  - kW x 1000 = watts. Nothing else is changed: the same run detection, uses, weather adjustment (hourly outdoor
//    temperature for Bangkok from Open-Meteo, the source used for Sibu), verdict rules and audit code as for my own meter.
//  - Time: the building's wall-clock time is read as the app's clock (the app works in UTC+8). Only the time of day matters.
//  - Nobody recorded changes to these units and the paper gives no maintenance log, so "nothing changed" is an
//    assumption here, weaker than on my own meter. A "false saving" below may be a real change nobody wrote down.
//  - Reported: week against week moved along one day at a time (total electricity against JimatProof: false savings,
//    and a 20% cut put in by code), the same cut made as thermostat pauses, and every sixth hour tried as the moment
//    of change (every second hour on my own 29 days; six here to keep the run short).
//  - The sample file for the website: the first 6 weeks, from its first use, of the unit with the lowest running power
//    (the closest to a home air conditioner) that has at least 30 uses in those weeks.
//
// Added after the first run (23 Dec 2026, 17:52 MYT), and kept apart from what is above:
//  - The first run is reported as it came out: 58 false savings in 1,032 comparisons, all on the five units whose power
//    swings with the load, none on the one unit with a steady power. From that came the steady-power rule (mvUses.ts).
//    The second run reports the same figures again, and next to them what is left with that rule. The rule was made
//    from these units, so their result with it is not a test of it.
//  - A second sample file: the steady unit with the most uses, so the website has one unit it judges and one it refuses.

import fs from "node:fs";
import path from "node:path";
import { auditMethods, everyTime, pauseTest } from "../src/lib/audit";
import { analyse } from "../src/lib/claims";
import type { Reading } from "../src/lib/readings";
import { detectRuns } from "../src/lib/sessions";
import type { WeatherData } from "../src/lib/weather";

const file = process.argv[2];
const only = process.argv[3];
if (!file) throw new Error("Give the path of 2018Floor7.csv (see the top of this script).");
const root = path.join(__dirname, "..");
const partsDir = path.join(path.dirname(file), "parts");
const SOURCE = "CU-BEMS (Pipattanasomporn et al., Scientific Data 2020), https://doi.org/10.6084/m9.figshare.11726517.v6, CC BY 4.0";

// Wall-clock time of the building, read as the app's clock.
const at = (text: string) => Date.parse(`${text.trim().replace(" ", "T")}+08:00`);

const lines = fs.readFileSync(file, "utf8").split(/\r?\n/).filter((l) => l.length > 0);
const header = lines[0].split(",").map((h) => h.replace(/^\uFEFF/, "").trim());
const units = header.map((h, i) => ({ name: h.replace(/\(kW\)$/i, ""), i })).filter((u) => /_AC\d*\(kW\)$/i.test(header[u.i]));
if (units.length === 0) throw new Error("No air-conditioner columns found.");

async function weather(first: number, last: number): Promise<WeatherData> {
  const cache = path.join(root, "data", "public-dataset-weather.json");
  if (!fs.existsSync(cache)) {
    const day = (t: number) => new Date(t + 8 * 3_600_000).toISOString().slice(0, 10);
    // Chulalongkorn University, Bangkok. Local hours, so the keys match the building's wall clock.
    const url = `https://archive-api.open-meteo.com/v1/archive?latitude=13.7384&longitude=100.5321&start_date=${day(first)}&end_date=${day(last)}&hourly=temperature_2m,relative_humidity_2m,precipitation&timezone=Asia%2FBangkok`;
    const d = (await (await fetch(url)).json()) as { hourly: { time: string[]; temperature_2m: number[]; relative_humidity_2m: number[]; precipitation: number[] } };
    const hours = Object.fromEntries(d.hourly.time.map((t, i) => [t, [d.hourly.temperature_2m[i], d.hourly.relative_humidity_2m[i], d.hourly.precipitation[i]]]));
    fs.writeFileSync(cache, JSON.stringify({ place: "Bangkok (Chulalongkorn University)", source: "Open-Meteo archive, CC BY 4.0", hours }));
  }
  return JSON.parse(fs.readFileSync(cache, "utf8")) as WeatherData;
}

function readingsOf(col: number): Reading[] {
  const out: Reading[] = [];
  for (let k = 1; k < lines.length; k++) {
    const cells = lines[k].split(",");
    const t = at(cells[0] ?? "");
    const raw = (cells[col] ?? "").trim();
    const w = raw === "" ? Number.NaN : Number(raw) * 1000;
    if (Number.isFinite(t) && Number.isFinite(w) && w >= 0) out.push({ t, w });
  }
  return out.sort((a, b) => a.t - b.t);
}

function report(name: string, readings: Reading[], w: WeatherData) {
  const a = analyse(readings, w);
  const audit = auditMethods(a);
  const week = audit.totals.rows.find((r) => r.days === 7)!;
  const pause = Number.isFinite(a.signature.medianPauseMin) && a.signature.medianPauseMin > 0 ? a.signature.medianPauseMin : 10;
  return {
    unit: name,
    whileRunningW: a.signature.stepW,
    mostRunsW: [a.signature.stepP10W, a.signature.stepP90W],
    /** How far apart most runs are, percent of the typical running power (the figure the inverter check uses). */
    runSpreadPct: a.signature.stepW > 0 ? Math.round(((a.signature.stepP90W - a.signature.stepP10W) / a.signature.stepW) * 100) : null,
    days: a.days.length,
    fullDays: a.days.filter((d) => d.windows.all.coverage >= 0.8).length,
    uses: a.uses.length,
    kwhPerDay: a.pace.perDay,
    weekAgainstWeek: {
      comparisons: week.comparisons,
      totalFalse: week.plainFalse,
      jimatproofFalse: week.checkerFalse,
      totalSeesCut: week.plainSeen,
      jimatproofSeesCut: week.checkerSeen,
      biggestDropPct: week.biggestPct,
      tooEarly: week.tooEarly,
      // With the steady-power rule, added after the first run:
      notSteady: week.notSteady,
      jimatproofFalseSteady: week.steadyFalse,
      jimatproofSeesCutSteady: week.steadySeen,
    },
    sameMeasurePower: audit.byMetric.avgW,
    pauses: a.uses.length ? pauseTest(a, detectRuns(readings), w, pause) : null,
    everySixthHour: a.uses.length ? everyTime(a.uses, readings.at(-1)!.t, 6) : null,
  };
}

const first = at(lines[1].split(",")[0]);
const last = at(lines.at(-1)!.split(",")[0]);
const w = await weather(first, last);
fs.mkdirSync(partsDir, { recursive: true });
for (const u of units) {
  if (only && u.name !== only) continue;
  const part = path.join(partsDir, `${u.name}.json`);
  if (fs.existsSync(part)) continue;
  const readings = readingsOf(u.i);
  fs.writeFileSync(part, JSON.stringify(readings.length ? report(u.name, readings, w) : { unit: u.name, uses: 0 }));
  console.log("done", u.name);
}
if (only) process.exit(0);

type Unit = ReturnType<typeof report>;
const all = units.map((u) => JSON.parse(fs.readFileSync(path.join(partsDir, `${u.name}.json`), "utf8")) as Unit);
const sum = (f: (u: Unit) => number) => all.reduce((s, u) => s + (u.uses ? f(u) : 0), 0);
const out = {
  note: "Aggregates from a public dataset, made by scripts/public-dataset.ts with the rules unchanged. No change to these units is on record, but nobody was watching for one, so a false saving here may be a real change nobody wrote down.",
  source: SOURCE,
  file: path.basename(file),
  period: { first: new Date(first + 8 * 3_600_000).toISOString().slice(0, 10), last: new Date(last + 8 * 3_600_000).toISOString().slice(0, 10) },
  units: all,
  total: {
    units: all.length,
    comparisons: sum((u) => u.weekAgainstWeek.comparisons),
    totalFalse: sum((u) => u.weekAgainstWeek.totalFalse),
    jimatproofFalse: sum((u) => u.weekAgainstWeek.jimatproofFalse),
    totalSeesCut: sum((u) => u.weekAgainstWeek.totalSeesCut),
    jimatproofSeesCut: sum((u) => u.weekAgainstWeek.jimatproofSeesCut),
    pauseComparisons: sum((u) => u.pauses?.comparisons ?? 0),
    seenAsPauses: sum((u) => u.pauses?.seenAsPauses ?? 0),
    seenAsEarlyStop: sum((u) => u.pauses?.seenAsEarlyStop ?? 0),
    sweepLooks: sum((u) => u.everySixthHour?.week.tests ?? 0),
    sweepFalse: sum((u) => u.everySixthHour?.week.falseSavings ?? 0),
    sweepSeen: sum((u) => u.everySixthHour?.week.seen ?? 0),
    // With the steady-power rule, added after the first run:
    tooEarly: sum((u) => u.weekAgainstWeek.tooEarly),
    notSteady: sum((u) => u.weekAgainstWeek.notSteady),
    jimatproofFalseSteady: sum((u) => u.weekAgainstWeek.jimatproofFalseSteady),
    jimatproofSeesCutSteady: sum((u) => u.weekAgainstWeek.jimatproofSeesCutSteady),
    sweepRefused: sum((u) => u.everySixthHour?.steady.refused ?? 0),
    sweepFalseSteady: sum((u) => u.everySixthHour?.steady.falseSavings ?? 0),
    sweepSeenSteady: sum((u) => u.everySixthHour?.steady.seen ?? 0),
  },
};
fs.writeFileSync(path.join(root, "data", "public-dataset-summary.json"), `${JSON.stringify(out, null, 2)}\n`);
console.log(JSON.stringify(out.total, null, 1));

// The sample files for the website (see the rules at the top): the unit with the lowest running power, and the steady
// unit with the most uses. Six weeks from the first use, with at least 30 uses in them.
const SIX_WEEKS = 42 * 86_400_000;
const samples = path.join(root, "public", "samples");
fs.mkdirSync(samples, { recursive: true });
const notes: string[] = [];
function sample(name: string, order: Unit[], what: string) {
  for (const u of order) {
    const readings = readingsOf(units.find((x) => x.name === u.unit)!.i);
    const firstUse = analyse(readings, w).uses[0]?.start;
    if (firstUse === undefined) continue;
    const from = Math.floor((firstUse + 8 * 3_600_000) / 86_400_000) * 86_400_000 - 8 * 3_600_000; // local midnight before the first use
    const cut = readings.filter((r) => r.t >= from && r.t < from + SIX_WEEKS);
    if (analyse(cut, w).uses.length < 30) continue;
    const rows = cut.map((r) => `${new Date(r.t + 8 * 3_600_000).toISOString().slice(0, 19)}+08:00,${Math.round(r.w)}`);
    fs.writeFileSync(path.join(samples, name), `timestamp,watts\n${rows.join("\n")}\n`);
    notes.push(`- \`${name}\`: unit ${u.unit} (${what}), six weeks from ${new Date(from + 8 * 3_600_000).toISOString().slice(0, 10)}, ${cut.length.toLocaleString("en")} readings.`);
    console.log("sample:", name, u.unit, cut.length, "rows");
    return;
  }
}
const ran = all.filter((x) => x.uses > 0);
sample("cu-bems-office-ac.csv", [...ran].sort((x, y) => x.whileRunningW - y.whileRunningW), "the lowest running power; its power swings, so JimatProof does not judge it");
sample("cu-bems-office-ac-steady.csv", ran.filter((x) => (x.runSpreadPct ?? 100) < 20).sort((x, y) => y.uses - x.uses), "a steady power, like the sample house");
fs.copyFileSync(path.join(root, "data", "public-dataset-weather.json"), path.join(samples, "cu-bems-weather.json"));
fs.writeFileSync(
  path.join(samples, "README.md"),
  `# Sample files\n\nExcerpts of ${SOURCE}, from \`${path.basename(file)}\`, one reading a minute:\n\n${notes.join("\n")}\n\nChanges made: kW x 1000 = watts, rounded to whole watts; the building's wall-clock time written with the app's fixed UTC+8 offset; rows with no value left out. \`cu-bems-weather.json\` is hourly outdoor weather for Bangkok from Open-Meteo (CC BY 4.0).\n`,
);
