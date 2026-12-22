"use client";

import type { DaySeries } from "@/lib/series";

const BUCKET_MIN = 2;
export type Phase = "before" | "after" | "transition" | "none";

/** One meter day (08:00 → 08:00) as a strip: coloured blocks where the appliance ran, grey where data is missing. */
export function DayStrip({ s, phase, window }: { s: DaySeries; phase: Phase; window?: { from: number; to: number } }) {
  const color = phase === "after" ? "var(--after)" : phase === "transition" ? "var(--warn)" : "var(--before)";
  const gaps: { from: number; to: number }[] = [];
  let g: number | null = null;
  s.points.forEach((p, i) => {
    if (p === null && g === null) g = i;
    if (p !== null && g !== null) {
      gaps.push({ from: g * BUCKET_MIN, to: i * BUCKET_MIN });
      g = null;
    }
  });
  if (g !== null) gaps.push({ from: g * BUCKET_MIN, to: 1440 });
  // Time that has not happened yet (today) is not "missing data".
  const shown = gaps.map((x) => ({ from: x.from, to: Math.min(x.to, s.until) })).filter((x) => x.to > x.from);
  return (
    <svg viewBox="0 0 1440 28" preserveAspectRatio="none" width="100%" height="28" role="img" aria-label={`Appliance use on ${s.day}`}>
      <rect x="0" y="0" width="1440" height="28" rx="4" fill="var(--surface-2)" />
      {window && <rect x={window.from} y="0" width={window.to - window.from} height="28" fill="var(--accent-soft)" opacity="0.7" />}
      {s.until < 1440 && <rect x={s.until} y="0" width={1440 - s.until} height="28" fill="var(--bg)" opacity="0.6" />}
      {shown.map((x, i) => (
        <rect key={`g${i}`} x={x.from} y="11" width={x.to - x.from} height="6" fill="var(--line)" />
      ))}
      {s.runs.map((r, i) => (
        <rect key={i} x={r.from} y="3" width={Math.max(2, r.to - r.from)} height="22" rx="2" fill={color} />
      ))}
      {[240, 600, 960, 1320].map((x) => (
        <line key={x} x1={x} x2={x} y1="0" y2="28" stroke="var(--bg)" strokeWidth="2" />
      ))}
    </svg>
  );
}

export const STRIP_TICKS = ["08:00", "12:00", "16:00", "20:00", "00:00", "04:00", "08:00"];

/** Detailed power chart for one day (2-minute averages). */
export function DayChart({ s }: { s: DaySeries }) {
  const H = 180;
  const max = Math.max(1100, ...s.points.map((p) => p ?? 0));
  const y = (w: number) => H - (w / max) * (H - 10);
  const paths: string[] = [];
  let cur = "";
  s.points.forEach((p, i) => {
    const x = i * BUCKET_MIN;
    if (p === null) {
      if (cur) paths.push(cur);
      cur = "";
      return;
    }
    cur += `${cur ? "L" : "M"}${x},${y(p).toFixed(1)}`;
  });
  if (cur) paths.push(cur);
  return (
    <svg viewBox={`0 0 1440 ${H + 18}`} width="100%" role="img" aria-label={`Power on ${s.day}`}>
      {[0, 500, 1000].map((w) => (
        <g key={w}>
          <line x1="0" x2="1440" y1={y(w)} y2={y(w)} stroke="var(--line)" />
          <text x="4" y={y(w) - 4} fontSize="22" fill="var(--ink-3)" fontFamily="var(--mono)">
            {w} W
          </text>
        </g>
      ))}
      {paths.map((d, i) => (
        <path key={i} d={d} fill="none" stroke="var(--accent)" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
      ))}
      {STRIP_TICKS.map((t, i) => (
        <text key={i} x={Math.min(1400, i * 240 + 2)} y={H + 16} fontSize="22" fill="var(--ink-3)" fontFamily="var(--mono)">
          {t}
        </text>
      ))}
    </svg>
  );
}

/** Each use: outdoor °C (x) vs the compared value (y). Normal uses blue, after the change green; line = weather model. */
export function UseScatter({ result }: { result: import("@/lib/mvUses").UseResult }) {
  const pts = result.rows.filter((r) => r.tempC !== null);
  if (pts.length < 2) return null;
  const W = 640;
  const H = 220;
  const P = 36;
  const xs = pts.map((p) => p.tempC as number);
  const ys = pts.map((p) => p.value);
  const x0 = Math.floor(Math.min(...xs) - 0.5);
  const x1 = Math.ceil(Math.max(...xs) + 0.5);
  const y1 = Math.max(...ys) * 1.15;
  const sx = (x: number) => P + ((x - x0) / Math.max(1, x1 - x0)) * (W - P - 10);
  const sy = (y: number) => H - P - (y / (y1 || 1)) * (H - P - 10);
  const m = result.weatherModel;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ maxWidth: 640, display: "block", margin: "8px 0" }} role="img" aria-label="Each use against outdoor temperature">
      <line x1={P} x2={W - 10} y1={H - P} y2={H - P} stroke="var(--line)" />
      <line x1={P} x2={P} y1={10} y2={H - P} stroke="var(--line)" />
      {Array.from({ length: x1 - x0 + 1 }, (_, i) => x0 + i).map((x) => (
        <text key={x} x={sx(x)} y={H - P + 16} fontSize="11" textAnchor="middle" fill="var(--ink-3)" fontFamily="var(--mono)">
          {x}°
        </text>
      ))}
      <text x={P} y={H - 4} fontSize="11" fill="var(--ink-3)">outdoor temperature during the use (Sibu)</text>
      <text x={P + 4} y={18} fontSize="11" fill="var(--ink-3)">
        {result.plan.metricLabel} ({result.plan.unit})
      </text>
      {m && <line x1={sx(x0)} y1={sy(m.a + m.b * x0)} x2={sx(x1)} y2={sy(m.a + m.b * x1)} stroke="var(--before)" strokeDasharray="5 4" />}
      {pts.map((p) => (
        <circle key={p.id} cx={sx(p.tempC as number)} cy={sy(p.value)} r={p.side === "after" ? 6 : 5} fill={p.side === "after" ? "var(--after)" : "var(--before)"} opacity={0.9} />
      ))}
    </svg>
  );
}
