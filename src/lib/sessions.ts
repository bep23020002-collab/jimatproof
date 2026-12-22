// Find when the big appliance on the meter was running.
// A "run" is one continuous stretch above the on-threshold (for an air conditioner,
// one compressor run). A "session" groups runs separated by short pauses, so a
// thermostat cycling on and off for an evening counts as one use of the appliance.

import { type Reading, energy, mean, quantile, round } from "./readings";

export interface Run {
  start: number;
  end: number;
  minutes: number;
  meanW: number;
  medianW: number;
  kwh: number;
}

export interface Session {
  start: number;
  end: number;
  minutes: number;
  /** Minutes the appliance was actually drawing power (sum of its runs). */
  onMinutes: number;
  runs: number;
  kwh: number;
  meanOnW: number;
}

export interface DetectOptions {
  /** Power level that counts as "on". Default: standby + 50 W. */
  onW?: number;
  /** Sample dropouts up to this long do not end a run. */
  maxDropoutS?: number;
  /** Runs shorter than this are ignored (kettle blips, switching spikes). */
  minRunMin?: number;
  /** Runs closer together than this belong to the same session. */
  sessionGapMin?: number;
}

/** Standby power: the 10th percentile of all readings. */
export function standbyW(readings: Reading[]): number {
  return quantile(
    readings.map((r) => r.w),
    0.1,
  );
}

/**
 * "On" means at least 50 W above standby, or, for small appliances (a fan, a TV), 30% of the way
 * from standby to the appliance's high readings (99th percentile), but never less than 5 W above
 * standby. Large loads such as an air conditioner keep the 50 W rule.
 */
export function onThreshold(readings: Reading[], opts: DetectOptions = {}): number {
  if (opts.onW !== undefined) return opts.onW;
  const standby = standbyW(readings);
  const high = quantile(
    readings.map((r) => r.w),
    0.99,
  );
  return standby + Math.min(50, Math.max(5, 0.3 * (high - standby)));
}

export function detectRuns(readings: Reading[], opts: DetectOptions = {}): Run[] {
  const onW = onThreshold(readings, opts);
  const maxDropMs = (opts.maxDropoutS ?? 120) * 1000;
  const minRunMs = (opts.minRunMin ?? 3) * 60_000;
  const runs: Run[] = [];
  let startIdx = -1;
  let lastOnIdx = -1;
  const close = () => {
    if (startIdx < 0) return;
    const first = readings[startIdx];
    const last = readings[lastOnIdx];
    const end = last.t + 10_000;
    if (end - first.t >= minRunMs) {
      const ws: number[] = [];
      for (let k = startIdx; k <= lastOnIdx; k++) if (readings[k].w >= onW) ws.push(readings[k].w);
      runs.push({
        start: first.t,
        end,
        minutes: round((end - first.t) / 60_000, 1),
        meanW: round(mean(ws), 0),
        medianW: round(quantile(ws, 0.5), 0),
        kwh: round(energy(readings, first.t, end).kwh, 3),
      });
    }
    startIdx = -1;
    lastOnIdx = -1;
  };
  for (let i = 0; i < readings.length; i++) {
    const r = readings[i];
    if (r.w >= onW) {
      if (startIdx >= 0 && r.t - readings[lastOnIdx].t > maxDropMs) close();
      if (startIdx < 0) startIdx = i;
      lastOnIdx = i;
    } else if (startIdx >= 0 && r.t - readings[lastOnIdx].t > maxDropMs) {
      close();
    } else if (startIdx >= 0 && r.w < onW) {
      // A real "off" sample ends the run (dropouts are handled by the time check above).
      close();
    }
  }
  close();
  return runs;
}

export function groupSessions(runs: Run[], opts: DetectOptions = {}): Session[] {
  const gapMs = (opts.sessionGapMin ?? 20) * 60_000;
  const sessions: Session[] = [];
  let cur: Run[] = [];
  const flush = () => {
    if (cur.length === 0) return;
    const start = cur[0].start;
    const end = cur[cur.length - 1].end;
    const onMinutes = cur.reduce((a, r) => a + r.minutes, 0);
    const kwh = cur.reduce((a, r) => a + r.kwh, 0);
    sessions.push({
      start,
      end,
      minutes: round((end - start) / 60_000, 1),
      onMinutes: round(onMinutes, 1),
      runs: cur.length,
      kwh: round(kwh, 3),
      meanOnW: round(onMinutes > 0 ? (kwh * 1000 * 60) / onMinutes : 0, 0),
    });
    cur = [];
  };
  for (const r of runs) {
    if (cur.length > 0 && r.start - cur[cur.length - 1].end > gapMs) flush();
    cur.push(r);
  }
  flush();
  return sessions;
}

/** Summary of how the appliance behaves: the "signature" the agent uses to identify it. */
export interface Signature {
  standbyW: number;
  onThresholdW: number;
  runCount: number;
  sessionCount: number;
  /** Typical power while running, above standby. */
  stepW: number;
  stepP10W: number;
  stepP90W: number;
  medianRunMin: number;
  longestRunMin: number;
  medianSessionMin: number;
  /** Median pause between runs inside a session (thermostat cycling), minutes. NaN if none. */
  medianPauseMin: number;
  /** Share of running time in each local 3-hour block, 00–03 … 21–24. */
  hourShare: number[];
  totalOnHours: number;
  totalKwh: number;
  days: number;
}

export function signature(readings: Reading[], runs: Run[], sessions: Session[], localHourOf: (t: number) => number): Signature {
  const standby = standbyW(readings);
  const steps = runs.map((r) => r.medianW - standby);
  const pauses: number[] = [];
  for (let i = 1; i < runs.length; i++) {
    const gap = (runs[i].start - runs[i - 1].end) / 60_000;
    if (gap <= 20) pauses.push(gap);
  }
  const blocks = new Array(8).fill(0);
  let totalOnMs = 0;
  for (const r of runs) {
    for (let t = r.start; t < r.end; t += 60_000) {
      blocks[Math.min(7, Math.floor(localHourOf(t) / 3))] += 1;
    }
    totalOnMs += r.end - r.start;
  }
  const blockSum = blocks.reduce((a, b) => a + b, 0) || 1;
  const spanDays = readings.length > 1 ? (readings[readings.length - 1].t - readings[0].t) / 86_400_000 : 0;
  return {
    standbyW: round(standby, 1),
    onThresholdW: round(onThreshold(readings), 1),
    runCount: runs.length,
    sessionCount: sessions.length,
    stepW: round(quantile(steps, 0.5), 0),
    stepP10W: round(quantile(steps, 0.1), 0),
    stepP90W: round(quantile(steps, 0.9), 0),
    medianRunMin: round(quantile(runs.map((r) => r.minutes), 0.5), 1),
    longestRunMin: round(Math.max(0, ...runs.map((r) => r.minutes)), 1),
    medianSessionMin: round(quantile(sessions.map((s) => s.minutes), 0.5), 1),
    medianPauseMin: round(quantile(pauses, 0.5), 1),
    hourShare: blocks.map((b) => round(b / blockSum, 3)),
    totalOnHours: round(totalOnMs / 3_600_000, 2),
    totalKwh: round(runs.reduce((a, r) => a + r.kwh, 0), 2),
    days: round(spanDays, 2),
  };
}
