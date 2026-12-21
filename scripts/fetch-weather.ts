// Save hourly outdoor weather for Sibu, Sarawak (Open-Meteo, free, no key) to data/weather.json.
//   npx vite-node scripts/fetch-weather.ts -- [pastDays]
// Stored in the repo so the published demo never depends on a live weather call.

import fs from "node:fs";
import path from "node:path";

const LAT = 2.2873;
const LON = 111.8305;
const past = Number(process.argv.slice(2).filter((a) => a !== "--")[0] ?? 14);
const url =
  `https://api.open-meteo.com/v1/forecast?latitude=${LAT}&longitude=${LON}` +
  `&hourly=temperature_2m,relative_humidity_2m,precipitation&timezone=Asia%2FKuching&past_days=${past}&forecast_days=1`;

async function main() {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Open-Meteo ${res.status}`);
  const d = (await res.json()) as { hourly: { time: string[]; temperature_2m: number[]; relative_humidity_2m: number[]; precipitation: number[] } };
  const file = path.join(__dirname, "..", "data", "weather.json");
  const old = fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, "utf8")) as { hours: Record<string, [number, number, number]> }) : { hours: {} };
  const hours: Record<string, [number, number, number]> = { ...old.hours };
  const now = Date.now();
  d.hourly.time.forEach((t, i) => {
    // Only keep hours that have happened (forecasts are not observations).
    if (Date.parse(`${t}:00+08:00`) > now) return;
    hours[t] = [d.hourly.temperature_2m[i], d.hourly.relative_humidity_2m[i], d.hourly.precipitation[i]];
  });
  const out = {
    place: "Sibu, Sarawak",
    lat: LAT,
    lon: LON,
    source: "Open-Meteo (open-meteo.com), hourly temperature_2m °C, relative_humidity_2m %, precipitation mm; local time UTC+8",
    fetchedAt: new Date().toISOString(),
    hours: Object.fromEntries(Object.entries(hours).sort()),
  };
  fs.writeFileSync(file, JSON.stringify(out, null, 1) + "\n");
  console.log(`weather.json: ${Object.keys(out.hours).length} hours, ${Object.keys(out.hours)[0]} → ${Object.keys(out.hours).at(-1)}`);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
