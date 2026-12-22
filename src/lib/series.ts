// Per-day power series for the day strips and charts (2-minute buckets from 08:00). Pure.

import { DAY_START_HOUR } from "./days";
import { type Reading, localTime } from "./readings";
import type { Run } from "./sessions";

export interface DaySeries {
  day: string;
  /** Minutes from 08:00 and average watts, 2-minute buckets (null = no data). */
  points: (number | null)[];
  runs: { from: number; to: number; w: number }[];
  /** Minutes from 08:00 that have already happened (less than 1440 only for today). */
  until: number;
}

const BUCKET_MIN = 2;

export function series(readings: Reading[], runs: Run[], days: string[], now = Date.now()): DaySeries[] {
  return days.map((day) => {
    const start = localTime(day, DAY_START_HOUR);
    const n = (24 * 60) / BUCKET_MIN;
    const sum = new Array<number>(n).fill(0);
    const cnt = new Array<number>(n).fill(0);
    for (const r of readings) {
      if (r.t < start || r.t >= start + 86_400_000) continue;
      const i = Math.floor((r.t - start) / (BUCKET_MIN * 60_000));
      sum[i] += r.w;
      cnt[i] += 1;
    }
    return {
      day,
      until: Math.max(0, Math.min(1440, (now - start) / 60_000)),
      points: sum.map((s, i) => (cnt[i] ? Math.round(s / cnt[i]) : null)),
      runs: runs
        .filter((r) => r.end > start && r.start < start + 86_400_000)
        .map((r) => ({ from: Math.max(0, (r.start - start) / 60_000), to: Math.min(1440, (r.end - start) / 60_000), w: r.meanW })),
    };
  });
}
