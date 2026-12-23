// Browser-safe helpers for the sample house (earlier.ts itself reads files).
import type { ClaimInput } from "./claims";
import type { EarlierSummary } from "./earlier";

export type { EarlierSummary };

/** The sample house as judged: shares, pace and power band from all of its days; the use list stays the published one. */
export function onAllDays<T extends ClaimInput>(a: T, e: EarlierSummary | null): T {
  return e?.record ? { ...a, signature: e.record.signature, pace: e.record.pace, hourly: e.record.hourly } : a;
}
