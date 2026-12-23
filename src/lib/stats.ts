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

/** Ranks of all values (1 = smallest), ties get the average rank. */
export function ranks(values: number[]): number[] {
  const idx = values.map((v, i) => [v, i] as const).sort((x, y) => x[0] - y[0]);
  const r = new Array<number>(values.length);
  for (let i = 0; i < idx.length; ) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
    const avg = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) r[idx[k][1]] = avg;
    i = j + 1;
  }
  return r;
}

/**
 * One-sided permutation rank test (Mann–Whitney style): are the `after` values lower?
 * Statistic: mean rank of `before` minus mean rank of `after`. The p-value is the share of
 * random relabelings of the same values that give a gap at least this large — "if the change
 * did nothing, how often would luck alone look this good?" Ranks make it robust to outliers,
 * and unlike a difference of medians it is not stuck when values repeat.
 */
export function permutationTest(before: number[], after: number[], iterations = 20_000, seed = 42): { observed: number; p: number; iterations: number } {
  if (before.length === 0 || after.length === 0) return { observed: NaN, p: NaN, iterations: 0 };
  const all = [...before, ...after];
  const r = ranks(all);
  const nB = before.length;
  const nA = after.length;
  const total = r.reduce((x, y) => x + y, 0);
  const stat = (sumB: number) => sumB / nB - (total - sumB) / nA;
  const observed = stat(r.slice(0, nB).reduce((x, y) => x + y, 0));
  const rand = rng(seed);
  const buf = r.slice();
  let atLeast = 0;
  for (let i = 0; i < iterations; i++) {
    let sumB = 0;
    // partial Fisher–Yates: draw nB ranks for the "before" group
    for (let j = 0; j < nB; j++) {
      const k = j + Math.floor(rand() * (buf.length - j));
      const tmp = buf[j];
      buf[j] = buf[k];
      buf[k] = tmp;
      sumB += buf[j];
    }
    if (stat(sumB) >= observed - 1e-9) atLeast++;
  }
  return { observed, p: (atLeast + 1) / (iterations + 1), iterations };
}

/** Number of ways to choose k of n, capped so it never overflows. */
function choose(n: number, k: number, cap = 1e9): number {
  let c = 1;
  for (let i = 1; i <= Math.min(k, n - k); i++) {
    c = (c * (n - i + 1)) / i;
    if (c > cap) return cap;
  }
  return Math.round(c);
}

/**
 * The same one-sided rank test, but shuffling whole blocks (days) instead of single uses.
 * Uses on one day share the weather and the people at home, so they are not separate pieces of
 * evidence; shuffling them one by one makes luck look rarer than it is. Every relabeling is tried
 * when there are few enough of them, otherwise a seeded random sample. With few days the smallest
 * possible p is large, so a short test cannot be called proven.
 */
export function blockPermutationTest(
  before: { value: number; block: string }[],
  after: { value: number; block: string }[],
  iterations = 20_000,
  seed = 42,
): { observed: number; p: number; iterations: number; blocksBefore: number; blocksAfter: number; exact: boolean } {
  if (before.length === 0 || after.length === 0) return { observed: NaN, p: NaN, iterations: 0, blocksBefore: 0, blocksAfter: 0, exact: false };
  const r = ranks([...before.map((x) => x.value), ...after.map((x) => x.value)]);
  // A day with the change in the middle counts as two blocks, one on each side.
  const sums = new Map<string, { sum: number; n: number }>();
  const add = (key: string, rank: number) => {
    const b = sums.get(key) ?? { sum: 0, n: 0 };
    b.sum += rank;
    b.n++;
    sums.set(key, b);
  };
  before.forEach((x, i) => add(`b:${x.block}`, r[i]));
  after.forEach((x, i) => add(`a:${x.block}`, r[before.length + i]));
  const keys = [...sums.keys()];
  const blocks = keys.map((k) => sums.get(k)!);
  const nAfter = keys.filter((k) => k.startsWith("a:")).length;
  const nBefore = keys.length - nAfter;
  const total = blocks.reduce((x, b) => x + b.sum, 0);
  const count = blocks.reduce((x, b) => x + b.n, 0);
  const stat = (sumA: number, cA: number) => (total - sumA) / (count - cA) - sumA / cA;
  const afterIdx = keys.map((k, i) => (k.startsWith("a:") ? i : -1)).filter((i) => i >= 0);
  const observed = stat(
    afterIdx.reduce((x, i) => x + blocks[i].sum, 0),
    afterIdx.reduce((x, i) => x + blocks[i].n, 0),
  );
  const ways = choose(keys.length, nAfter);
  if (ways <= iterations) {
    let atLeast = 0;
    const walk = (from: number, left: number, sumA: number, cA: number) => {
      if (left === 0) {
        if (stat(sumA, cA) >= observed - 1e-9) atLeast++;
        return;
      }
      for (let i = from; i <= blocks.length - left; i++) walk(i + 1, left - 1, sumA + blocks[i].sum, cA + blocks[i].n);
    };
    walk(0, nAfter, 0, 0);
    return { observed, p: atLeast / ways, iterations: ways, blocksBefore: nBefore, blocksAfter: nAfter, exact: true };
  }
  const rand = rng(seed);
  const idx = blocks.map((_, i) => i);
  let atLeast = 0;
  for (let it = 0; it < iterations; it++) {
    let sumA = 0;
    let cA = 0;
    for (let j = 0; j < nAfter; j++) {
      const k = j + Math.floor(rand() * (idx.length - j));
      [idx[j], idx[k]] = [idx[k], idx[j]];
      sumA += blocks[idx[j]].sum;
      cA += blocks[idx[j]].n;
    }
    if (stat(sumA, cA) >= observed - 1e-9) atLeast++;
  }
  return { observed, p: (atLeast + 1) / (iterations + 1), iterations, blocksBefore: nBefore, blocksAfter: nAfter, exact: false };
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
