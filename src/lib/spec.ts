// The appliance's published specification, and how the meter compares with it.
// Deterministic comparison; the spec itself comes from the maker's document.

import { round } from "./readings";

export interface ApplianceSpec {
  model: string;
  /** Where the numbers come from (document name) and a link to it. */
  source: string;
  sourceUrl: string;
  /** How the numbers were read from the document. */
  readBy: string;
  inverter: boolean;
  ratedInputW: number | null;
  minInputW: number | null;
  maxInputW: number | null;
  ratedCurrentA: number | null;
  coolingRatedBtuh: number | null;
  cspf: number | null;
  /** False until the owner confirms the model on the unit's own rating label. */
  checkedOnLabel: boolean;
}

export interface SpecCheck {
  measuredW: number;
  withinRange: boolean | null;
  /** Measured running power as a share of the maximum input, percent. */
  shareOfMaxPct: number | null;
  /** Measured vs rated input, percent difference. */
  vsRatedPct: number | null;
  summary: string;
}

export function checkSpec(spec: ApplianceSpec, measuredW: number): SpecCheck {
  const withinRange = spec.minInputW !== null && spec.maxInputW !== null ? measuredW >= spec.minInputW * 0.9 && measuredW <= spec.maxInputW * 1.1 : null;
  const shareOfMaxPct = spec.maxInputW ? round((measuredW / spec.maxInputW) * 100, 0) : null;
  const vsRatedPct = spec.ratedInputW ? round(((measuredW - spec.ratedInputW) / spec.ratedInputW) * 100, 0) : null;
  const parts: string[] = [];
  if (withinRange !== null)
    parts.push(withinRange ? `${measuredW} W is inside the published ${spec.minInputW}–${spec.maxInputW} W range` : `${measuredW} W is outside the published ${spec.minInputW}–${spec.maxInputW} W range`);
  if (shareOfMaxPct !== null && spec.inverter)
    parts.push(
      shareOfMaxPct >= 70
        ? `it runs at about ${shareOfMaxPct}% of its maximum — an inverter this close to full power is working hard (a low setting or a hot room)`
        : `it runs at about ${shareOfMaxPct}% of its maximum`,
    );
  if (vsRatedPct !== null) parts.push(`${vsRatedPct > 0 ? "+" : ""}${vsRatedPct}% vs the rated input of ${spec.ratedInputW} W`);
  return { measuredW, withinRange, shareOfMaxPct, vsRatedPct, summary: parts.join("; ") + "." };
}
