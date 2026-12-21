// Tiny per-instance limit for the public demo, so judges can re-run the agent
// without anyone draining the Gemini quota.
const hits: number[] = [];
export function allowCall(limitPerHour = 30): boolean {
  const now = Date.now();
  while (hits.length && now - hits[0] > 3_600_000) hits.shift();
  if (hits.length >= limitPerHour) return false;
  hits.push(now);
  return true;
}
