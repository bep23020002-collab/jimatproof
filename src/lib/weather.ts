// Outdoor weather (hourly, Sibu) for explaining and adjusting air-conditioner use.

export interface WeatherData {
  place: string;
  source: string;
  /** "YYYY-MM-DDTHH:00" local time → [temperature °C, relative humidity %, precipitation mm]. */
  hours: Record<string, [number, number, number]>;
}

function key(t: number): string {
  return new Date(t + 8 * 3_600_000).toISOString().slice(0, 13) + ":00";
}

/** Outdoor temperature at time t, linearly interpolated between hourly values. Null if unknown. */
export function tempAt(w: WeatherData | null, t: number): number | null {
  if (!w) return null;
  const h0 = Math.floor(t / 3_600_000) * 3_600_000;
  const a = w.hours[key(h0)];
  const b = w.hours[key(h0 + 3_600_000)];
  if (!a && !b) return null;
  if (!a || !b) return (a ?? b)![0];
  const f = (t - h0) / 3_600_000;
  return a[0] + (b[0] - a[0]) * f;
}

/** Mean outdoor temperature over [from, to), sampled every 10 minutes. */
export function meanTemp(w: WeatherData | null, from: number, to: number): number | null {
  if (!w) return null;
  const vals: number[] = [];
  for (let t = from; t < to; t += 600_000) {
    const v = tempAt(w, t);
    if (v !== null) vals.push(v);
  }
  return vals.length ? vals.reduce((x, y) => x + y, 0) / vals.length : null;
}

/** Rain (mm) over [from, to). */
export function rainBetween(w: WeatherData | null, from: number, to: number): number | null {
  if (!w) return null;
  let sum = 0;
  let any = false;
  for (let t = Math.floor(from / 3_600_000) * 3_600_000; t < to; t += 3_600_000) {
    const h = w.hours[key(t)];
    if (h) {
      sum += h[2];
      any = true;
    }
  }
  return any ? sum : null;
}
