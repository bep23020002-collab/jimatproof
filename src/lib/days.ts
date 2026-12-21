// Group readings into "meter days" and time windows for before/after comparison.
// A meter day runs 08:00 → 08:00 local time, so one night is never split in two
// (this also matches GridGuard's daily log files, which start at 08:00 MYT).

import { type Reading, addDays, energy, localDate, localTime, round, slice } from "./readings";
import type { Run } from "./sessions";

export const DAY_START_HOUR = 8;

export interface Window {
  id: string;
  label: string;
  /** Local hours measured from the meter-day start date: 8 = 08:00, 24 = midnight, 32 = 08:00 next day. */
  fromHour: number;
  toHour: number;
}

export const WINDOWS: Window[] = [
  { id: "all", label: "Whole day (08:00–08:00)", fromHour: 8, toHour: 32 },
  { id: "day", label: "Daytime (08:00–18:00)", fromHour: 8, toHour: 18 },
  { id: "evening", label: "Evening (18:00–23:00)", fromHour: 18, toHour: 23 },
  { id: "night", label: "Late night (23:00–08:00)", fromHour: 23, toHour: 32 },
];

export function windowById(id: string): Window {
  const w = WINDOWS.find((x) => x.id === id);
  if (!w) throw new Error(`unknown window ${id}`);
  return w;
}

export interface WindowStats {
  kwh: number;
  /** Energy above standby, i.e. what the appliance itself used. */
  applianceKwh: number;
  onHours: number;
  coverage: number;
}

export interface DayStats {
  /** Meter-day key: the local date at 08:00 when the day starts. */
  day: string;
  windows: Record<string, WindowStats>;
}

/** Meter-day key for a time: readings before 08:00 belong to the previous date. */
export function meterDay(t: number): string {
  const d = localDate(t);
  return t < localTime(d, DAY_START_HOUR) ? addDays(d, -1) : d;
}

export function windowRange(day: string, w: Window): [number, number] {
  return [localTime(day, w.fromHour), localTime(day, w.toHour)];
}

function onHoursIn(runs: Run[], from: number, to: number): number {
  let ms = 0;
  for (const r of runs) {
    const s = Math.max(r.start, from);
    const e = Math.min(r.end, to);
    if (e > s) ms += e - s;
  }
  return ms / 3_600_000;
}

export function dayStats(readings: Reading[], runs: Run[], standbyW: number, days?: string[]): DayStats[] {
  if (readings.length === 0) return [];
  const keys = days ?? uniqueDays(readings);
  return keys.map((day) => {
    const windows: Record<string, WindowStats> = {};
    for (const w of WINDOWS) {
      const [from, to] = windowRange(day, w);
      const all = energy(readings, from, to);
      const above = energy(readings, from, to, { aboveW: standbyW });
      windows[w.id] = {
        kwh: round(all.kwh, 3),
        applianceKwh: round(above.kwh, 3),
        onHours: round(onHoursIn(runs, from, to), 2),
        coverage: round(all.coverage, 3),
      };
    }
    return { day, windows };
  });
}

export function uniqueDays(readings: Reading[]): string[] {
  const set = new Set<string>();
  for (const r of readings) set.add(meterDay(r.t));
  return [...set].sort();
}

/** Readings of one meter day (08:00 → 08:00). */
export function readingsOfDay(readings: Reading[], day: string): Reading[] {
  return slice(readings, localTime(day, DAY_START_HOUR), localTime(day, DAY_START_HOUR + 24));
}
