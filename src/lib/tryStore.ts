// Limits, cache and recorded runs for Gemini on the /try page. Gemini's free tier allows
// 20 requests per model per day and one /try run uses 2–4 requests, so the public demo is capped,
// identical requests are answered from a cache, and the sample house has recorded runs to fall
// back on. All in memory per server instance, except the recorded runs (a file in the repo).

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { ClaimInput } from "./claims";
import type { TryResult } from "./agent/tryAgent";

const FILE = path.join(process.cwd(), "data", "try-ai-recorded.json");

export interface RecordedRun {
  key: string;
  question: string | null;
  result: TryResult;
}

/** Same data and same question give the same key (whitespace and case in the question ignored). */
export function tryKey(a: ClaimInput, question: string | null): string {
  const q = (question ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  const data = { s: a.signature, p: a.pace, h: a.hourly, u: a.uses.map((u) => [u.start, u.end, u.kwh, u.avgW, u.tempC]) };
  return crypto.createHash("sha256").update(JSON.stringify({ data, q })).digest("hex").slice(0, 24);
}

export function loadRecorded(): RecordedRun[] {
  try {
    return JSON.parse(fs.readFileSync(FILE, "utf8")) as RecordedRun[];
  } catch {
    return [];
  }
}

/** The recorded run shown on both pages to say who does what: the made-up seller, where code threw out the AI's advice. */
export function exampleRun(): TryResult | null {
  return loadRecorded().find((r) => r.question?.startsWith("The seller says") && r.result.nextStepWas)?.result ?? null;
}

export function findRecorded(key: string): RecordedRun | undefined {
  return loadRecorded().find((r) => r.key === key);
}

export function saveRecorded(run: RecordedRun, max = 12) {
  const all = [run, ...loadRecorded().filter((r) => r.key !== run.key)].slice(0, max);
  fs.writeFileSync(FILE, `${JSON.stringify(all, null, 2)}\n`);
}

/** Questions the sample house has a recorded run for (shown as suggestions). */
export function recordedQuestions(): (string | null)[] {
  return loadRecorded().map((r) => r.question);
}

const cache = new Map<string, { at: number; result: TryResult }>();
const DAY = 86_400_000;

export function cached(key: string): TryResult | undefined {
  const c = cache.get(key);
  if (!c || Date.now() - c.at > DAY) return undefined;
  return c.result;
}

export function remember(key: string, result: TryResult) {
  cache.set(key, { at: Date.now(), result });
  if (cache.size > 200) cache.delete(cache.keys().next().value as string);
}

const perIp = new Map<string, number[]>();
let today = "";
let todayCount = 0;

export function dailyLimit(): number {
  const n = Number(process.env.TRY_AI_DAILY_LIMIT);
  return Number.isFinite(n) && n >= 0 ? n : 24;
}

/** null if a live run is allowed (and counts it); otherwise the reason it is not. */
export function takeLiveRun(ip: string, perHour = 8): string | null {
  const now = Date.now();
  const d = new Date(now + 8 * 3_600_000).toISOString().slice(0, 10);
  if (d !== today) {
    today = d;
    todayCount = 0;
  }
  if (todayCount >= dailyLimit())
    return `This demo's daily limit of ${dailyLimit()} live AI runs is used up (Gemini's free tier allows 20 requests per model a day). It resets at midnight, Malaysia time.`;
  const hits = (perIp.get(ip) ?? []).filter((t) => now - t < 3_600_000);
  if (hits.length >= perHour) return `You have used ${perHour} live AI runs this hour. Try again later.`;
  hits.push(now);
  perIp.set(ip, hits);
  todayCount++;
  return null;
}
