// Power readings from a GridGuard meter and the basic maths on them.
// Everything here is deterministic: the LLM never computes energy or money.

/** One meter sample: epoch milliseconds and active power in watts. */
export interface Reading {
  t: number;
  w: number;
}

/** Malaysia has one time zone (UTC+8) and no daylight saving. */
export const TZ_OFFSET_MIN = 8 * 60;
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/** Samples further apart than this are treated as a data gap, not as a long sample. */
export const DEFAULT_MAX_GAP_S = 60;

/** Local wall-clock hour (0–24, fractional) of an epoch time in Malaysia. */
export function localHour(t: number): number {
  const local = t + TZ_OFFSET_MIN * 60_000;
  return (((local % DAY_MS) + DAY_MS) % DAY_MS) / HOUR_MS;
}

/** Local calendar date (YYYY-MM-DD) of an epoch time in Malaysia. */
export function localDate(t: number): string {
  return new Date(t + TZ_OFFSET_MIN * 60_000).toISOString().slice(0, 10);
}

/** Epoch ms of a local Malaysian wall-clock time, e.g. ("2026-12-21", 8) → 21 Dec 08:00 MYT. */
export function localTime(date: string, hour: number): number {
  return Date.parse(`${date}T00:00:00Z`) - TZ_OFFSET_MIN * 60_000 + hour * HOUR_MS;
}

export function addDays(date: string, n: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}

/**
 * Parse a GridGuard telemetry CSV (the daily Google Sheet export, or the compact
 * `timestamp,active_power` format). Rows without a valid time or power are skipped.
 * The result is sorted by time and de-duplicated.
 */
/**
 * Find the time and power columns by name, whatever a meter calls them: "timestamp", "Time", "Date time";
 * "active_power", "Power (W)", "apower", "watts", "kW". A power-factor or price column is never taken for power.
 */
export function findColumns(header: string[]): { ti: number; wi: number; scale: number } {
  const h = header.map((x) => x.replace(/^\uFEFF/, "").trim().toLowerCase());
  const plain = h.map((x) => x.replace(/[^a-z0-9]/g, ""));
  const pick = (tests: ((x: string) => boolean)[]) => {
    for (const t of tests) {
      const i = plain.findIndex(t);
      if (i >= 0) return i;
    }
    return -1;
  };
  const ti = pick([(x) => x === "timestamp", (x) => x === "time" || x === "datetime" || x === "t", (x) => /^(local|start|unix|epoch)?(date)?time/.test(x), (x) => x.includes("timestamp") || x === "date"]);
  const bad = (x: string) => /factor|reactive|apparent|price|cost|energy|kwh|wh$/.test(x);
  const wi = pick([
    (x) => x === "activepower" || x === "watts" || x === "w" || x === "powerw",
    (x) => !bad(x) && /^(apower|power|watt|activepower|realpower|load|consumptionw|pw)/.test(x),
    (x) => !bad(x) && /power|watt/.test(x),
    (x) => x === "kw",
  ]);
  if (ti < 0 || wi < 0) throw new Error('The CSV needs a time column (such as "timestamp") and a power column in watts (such as "active_power" or "Power (W)").');
  return { ti, wi, scale: /kw(?!h)/.test(plain[wi]) ? 1000 : 1 };
}

export function parseReadingsCsv(text: string): Reading[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return [];
  const sep = lines[0].includes(",") ? "," : lines[0].includes(";") ? ";" : ",";
  const split = (l: string) => (sep === "," ? splitCsvLine(l) : l.split(";").map((c) => c.replace(/^"|"$/g, "")));
  const { ti, wi, scale } = findColumns(split(lines[0]));
  const out: Reading[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cells = split(lines[i]);
    const rawT = (cells[ti] ?? "").trim();
    const t = /^\d{12,14}$/.test(rawT) ? Number(rawT) : /^\d{10}(\.\d+)?$/.test(rawT) ? Number(rawT) * 1000 : Date.parse(rawT);
    const rawW = (cells[wi] ?? "").trim().replace(/\s*k?w$/i, "");
    const w = rawW === "" ? NaN : Number(sep === ";" ? rawW.replace(",", ".") : rawW) * scale;
    if (!Number.isFinite(t) || !Number.isFinite(w) || w < 0) continue;
    out.push({ t, w });
  }
  out.sort((a, b) => a.t - b.t);
  return out.filter((r, i) => i === 0 || r.t !== out[i - 1].t);
}

function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cur += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      cells.push(cur);
      cur = "";
    } else cur += c;
  }
  cells.push(cur);
  return cells;
}

/** Compact CSV used for the published data files. */
export function toCompactCsv(readings: Reading[]): string {
  const rows = readings.map((r) => `${new Date(r.t).toISOString()},${r.w}`);
  return ["timestamp,active_power", ...rows].join("\n") + "\n";
}

/** Readings with from <= t < to. Expects sorted input. */
export function slice(readings: Reading[], from: number, to: number): Reading[] {
  let lo = 0;
  let hi = readings.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (readings[mid].t < from) lo = mid + 1;
    else hi = mid;
  }
  const out: Reading[] = [];
  for (let i = lo; i < readings.length && readings[i].t < to; i++) out.push(readings[i]);
  return out;
}

export interface EnergyResult {
  /** Energy over the covered time, kWh. */
  kwh: number;
  /** Time covered by samples (gaps excluded), hours. */
  coveredHours: number;
  /** Share of the requested span that has data, 0–1. */
  coverage: number;
}

/**
 * Energy in [from, to). Each sample's power is held until the next sample
 * (the meter reports roughly every 10 s); gaps longer than maxGapS are not filled.
 */
export function energy(
  readings: Reading[],
  from: number,
  to: number,
  opts: { maxGapS?: number; aboveW?: number } = {},
): EnergyResult {
  const maxGapMs = (opts.maxGapS ?? DEFAULT_MAX_GAP_S) * 1000;
  const floor = opts.aboveW ?? 0;
  let wh = 0;
  let covered = 0;
  const rs = slice(readings, from - maxGapMs, to);
  for (let i = 0; i < rs.length; i++) {
    const a = rs[i];
    const nextT = i + 1 < rs.length ? rs[i + 1].t : Math.min(a.t + 10_000, to);
    const dt = nextT - a.t;
    if (dt <= 0 || dt > maxGapMs) continue;
    const s = Math.max(a.t, from);
    const e = Math.min(nextT, to);
    if (e <= s) continue;
    const ms = e - s;
    covered += ms;
    wh += (Math.max(0, a.w - floor) * ms) / HOUR_MS;
  }
  const span = Math.max(1, to - from);
  return { kwh: wh / 1000, coveredHours: covered / HOUR_MS, coverage: Math.min(1, covered / span) };
}

export function quantile(values: number[], q: number): number {
  if (values.length === 0) return NaN;
  const s = [...values].sort((a, b) => a - b);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}

export function mean(values: number[]): number {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : NaN;
}

/** Sample standard deviation (n − 1). NaN for fewer than two values. */
export function sd(values: number[]): number {
  if (values.length < 2) return NaN;
  const m = mean(values);
  return Math.sqrt(values.reduce((a, v) => a + (v - m) ** 2, 0) / (values.length - 1));
}

export function round(v: number, digits = 2): number {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}
