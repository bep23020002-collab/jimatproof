// Small, explainable statistics for the verification step.

import { mean, quantile } from "./readings";

/** Deterministic PRNG (mulberry32) so the same data always gives the same p-value. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const median = (v: number[]) => quantile(v, 0.5);

/**
 * One-sided permutation test: is `after` lower than `before`?
 * Statistic: median(before) − median(after). The p-value is the share of random
 * relabelings of the same values that give a gap at least this large.
 * "If the change did nothing, how often would chance alone look this good?"
 */
export function permutationTest(before: number[], after: number[], iterations = 20_000, seed = 42): { observed: number; p: number; iterations: number } {
  const observed = median(before) - median(after);
  if (before.length === 0 || after.length === 0) return { observed: NaN, p: NaN, iterations: 0 };
  const all = [...before, ...after];
  const nB = before.length;
  const rand = rng(seed);
  let atLeast = 0;
  const buf = all.slice();
  for (let i = 0; i < iterations; i++) {
    for (let j = buf.length - 1; j > 0; j--) {
      const k = Math.floor(rand() * (j + 1));
      const tmp = buf[j];
      buf[j] = buf[k];
      buf[k] = tmp;
    }
    const gap = median(buf.slice(0, nB)) - median(buf.slice(nB));
    if (gap >= observed - 1e-12) atLeast++;
  }
  return { observed, p: (atLeast + 1) / (iterations + 1), iterations };
}

/** Ordinary least squares y = a + b·x. Null when x has (almost) no spread. */
export function linearFit(x: number[], y: number[]): { a: number; b: number; r2: number; n: number } | null {
  const n = Math.min(x.length, y.length);
  if (n < 3) return null;
  const mx = mean(x);
  const my = mean(y);
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    sxx += (x[i] - mx) ** 2;
    sxy += (x[i] - mx) * (y[i] - my);
    syy += (y[i] - my) ** 2;
  }
  if (sxx < 1e-6) return null;
  const b = sxy / sxx;
  const a = my - b * mx;
  const r2 = syy > 0 ? (sxy * sxy) / (sxx * syy) : 0;
  return { a, b, r2, n };
}
