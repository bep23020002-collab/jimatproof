// Number guard: every number the LLM writes must already exist in the facts that
// deterministic code computed. If the model invents or mis-copies a figure, its
// text is rejected and a template is shown instead (and the UI says so).

const NUM = /(?<![\w.])-?\d{1,3}(?:,\d{3})+(?:\.\d+)?|(?<![\w.])-?\d+(?:\.\d+)?/g;

/** A measured or calculated quantity, so even a small number needs a source ("12 days", "8%", "3 kWh", "RM 4"). */
const UNIT_AFTER = /^\s*(?:-\s*)?(?:%|percent\b|(?:more |normal |full )?days?\b|weeks?\b|months?\b|kWh\b|Wh\b|kW\b|W\b|watts?\b|sen\b)/i;

function numbersIn(text: string): { raw: string; value: number; decimals: number; unit: boolean }[] {
  const out: { raw: string; value: number; decimals: number; unit: boolean }[] = [];
  for (const m of text.matchAll(NUM)) {
    const raw = m[0];
    const clean = raw.replace(/,/g, "");
    const value = Number(clean);
    if (!Number.isFinite(value)) continue;
    const dot = clean.indexOf(".");
    out.push({ raw, value, decimals: dot < 0 ? 0 : clean.length - dot - 1, unit: UNIT_AFTER.test(text.slice(m.index + raw.length)) || /RM\s*$/.test(text.slice(0, m.index)) });
  }
  return out;
}

/** Every number that appears anywhere in the facts (values, labels, dates, times). */
export function allowedNumbers(facts: unknown): number[] {
  const set = new Set<number>();
  for (const n of numbersIn(JSON.stringify(facts))) {
    set.add(n.value);
    set.add(Math.abs(n.value));
    // Shares stored as 0–1 may be written as percentages (0.244 → 24.4 %).
    if (Math.abs(n.value) > 0 && Math.abs(n.value) <= 1) set.add(Math.abs(n.value) * 100);
  }
  return [...set];
}

export interface GuardResult {
  ok: boolean;
  /** Numbers in the text that are not in the facts. */
  unknown: string[];
}

/**
 * A number in the text passes if some allowed number rounds to it at the precision the
 * text uses (so "0.9 kWh" may quote 0.907), or if it is a small bare count (0–12). A small number with a unit is
 * a quantity, not a count: Gemini once wrote "12 days of normal use" without asking any check for it.
 */
export function checkNumbers(text: string, allowed: number[]): GuardResult {
  const unknown: string[] = [];
  for (const n of numbersIn(text)) {
    if (!n.unit && Number.isInteger(n.value) && n.value >= 0 && n.value <= 12) continue;
    const f = 10 ** n.decimals;
    const hit = allowed.some((a) => Math.round(a * f) / f === n.value || Math.round(Math.abs(a) * f) / f === Math.abs(n.value));
    if (!hit) unknown.push(n.raw);
  }
  return { ok: unknown.length === 0, unknown };
}

/** Check every string inside an object (the model's structured answer). */
export function checkObject(obj: unknown, allowed: number[]): GuardResult {
  const unknown: string[] = [];
  const walk = (v: unknown) => {
    if (typeof v === "string") unknown.push(...checkNumbers(v, allowed).unknown);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(obj);
  return { ok: unknown.length === 0, unknown };
}
