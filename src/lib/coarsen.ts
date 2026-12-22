// Privacy for the published build: the shared air conditioner's use times would show when the
// housemates are home, so everything published is coarsened to whole hours. Pure functions.
//
// - Times of day with minutes ("09:12") become whole hours; a range "09:12–09:47" becomes
//   "09:00–10:00" (start rounded down, end rounded up). ISO timestamps of actions ("…T13:51:48Z",
//   when someone pressed a button) are left alone: they are not use times.
// - Numeric start/end times (ms) are rounded down/up to the hour.
// - Day series become hourly averages.

import type { DaySeries } from "./series";

const HOUR = 3_600_000;
const pad = (n: number) => String(n).padStart(2, "0");

export const floorHour = (t: number) => Math.floor(t / HOUR) * HOUR;
export const ceilHour = (t: number) => Math.ceil(t / HOUR) * HOUR;

// A time of day: not preceded by a digit, "T" or ":" (so ISO timestamps and h:mm:ss are skipped).
const RANGE = /(?<![\dT:])(\d{1,2}):(\d{2})(\s*[–-]\s*)(\d{1,2}):(\d{2})(?![\d:])/g;
const SINGLE = /(?<![\dT:])(\d{1,2}):(\d{2})(?![\d:])/g;

function upHour(h: number, m: number): string {
  return m === 0 ? `${pad(h)}:00` : `${pad((h + 1) % 24)}:00`;
}

/** Round every time of day in a text to whole hours (ranges widen to the hours they touch). */
export function coarsenText(s: string, roundUp = false): string {
  return s
    .replace(RANGE, (_all, h1, m1, sep, h2, m2) => `${pad(Number(h1))}:00${sep}${upHour(Number(h2), Number(m2))}`)
    .replace(SINGLE, (all, h, m) => (m === "00" ? all : roundUp ? upHour(Number(h), Number(m)) : `${pad(Number(h))}:00`));
}

/** True if the text still has a time of day with minutes (other than ISO timestamps). */
export function hasMinuteTimes(s: string): boolean {
  for (const m of s.matchAll(SINGLE)) if (m[2] !== "00") return true;
  return false;
}

/** Deep copy with every use time coarsened to the hour. */
export function coarsenDeep<T>(v: T, key = ""): T {
  if (typeof v === "string") return coarsenText(v, key === "end") as T;
  if (typeof v === "number") {
    if (v > 1e12 && (key === "start" || key === "t" || key === "from")) return floorHour(v) as T;
    if (v > 1e12 && (key === "end" || key === "to")) return ceilHour(v) as T;
    return v;
  }
  if (Array.isArray(v)) return v.map((x) => coarsenDeep(x, key)) as T;
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      if (k === "id" && typeof x === "string" && /^\d{4}-\d{2}-\d{2}T/.test(x)) out[k] = new Date(floorHour(Date.parse(x))).toISOString();
      else out[k] = coarsenDeep(x, k);
    }
    return out as T;
  }
  return v;
}

/** Hourly version of a day series: each hour shows its average power; runs become whole-hour blocks. */
export function hourlySeries(s: DaySeries): DaySeries {
  const perHour = 30; // 2-minute buckets per hour
  const points: (number | null)[] = [];
  for (let h = 0; h < 24; h++) {
    const chunk = s.points.slice(h * perHour, (h + 1) * perHour).filter((p): p is number => p !== null);
    const avg = chunk.length >= perHour * 0.5 ? Math.round(chunk.reduce((a, b) => a + b, 0) / chunk.length) : null;
    for (let i = 0; i < perHour; i++) points.push(avg);
  }
  const blocks: { from: number; to: number; w: number; n: number }[] = [];
  for (const r of s.runs) {
    const from = Math.floor(r.from / 60) * 60;
    const to = Math.min(1440, Math.ceil(r.to / 60) * 60);
    const last = blocks.at(-1);
    if (last && from <= last.to) {
      last.to = Math.max(last.to, to);
      last.w = (last.w * last.n + r.w) / (last.n + 1);
      last.n++;
    } else blocks.push({ from, to, w: r.w, n: 1 });
  }
  return {
    day: s.day,
    until: s.until >= 1440 ? 1440 : Math.floor(s.until / 60) * 60,
    points,
    runs: blocks.map((b) => ({ from: b.from, to: b.to, w: Math.round(b.w) })),
  };
}
