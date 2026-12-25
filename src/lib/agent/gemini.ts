// Minimal Gemini REST client with function calling. Server-side only (the key never
// reaches the browser). https://ai.google.dev/api/generate-content

export interface GeminiPart {
  text?: string;
  functionCall?: { name: string; args?: Record<string, unknown> };
  functionResponse?: { name: string; response: Record<string, unknown> };
  inlineData?: { mimeType: string; data: string };
  thoughtSignature?: string;
}
export interface GeminiContent {
  role: "user" | "model";
  parts: GeminiPart[];
}
export interface FunctionDeclaration {
  name: string;
  description: string;
  parameters?: Record<string, unknown>;
}

export interface ToolCallTrace {
  name: string;
  args: Record<string, unknown>;
  result: unknown;
}

export function geminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY);
}

/**
 * Models to try, best first. Checked on 21 Dec 2026 with this project's key: gemini-2.5-flash is
 * closed to new users, the newest Flash models are often busy (503), Pro is not in the free tier.
 * On 25 Dec, on the public site, 3-flash-preview gave both answers we traced, although 3.8-flash was
 * asked first; the waiting time suggests 3.8-flash timed out. So 3-flash-preview now goes first.
 * GEMINI_MODEL, if set, is tried first.
 */
export const MODEL_CHAIN = ["gemini-3-flash-preview", "gemini-3.5-flash", "gemini-3.5-flash-lite", "gemini-3.8-flash"];

/** Free tier (checked 21 Dec 2026): 20 requests per day per model, so every request counts. */

/** Models that were busy recently are skipped for a while (per server instance). */
const busyUntil = new Map<string, number>();
const BUSY_MS = 10 * 60_000;

export function geminiModels(): string[] {
  const first = process.env.GEMINI_MODEL?.trim();
  const all = first ? [first, ...MODEL_CHAIN.filter((m) => m !== first)] : MODEL_CHAIN;
  const now = Date.now();
  const free = all.filter((m) => (busyUntil.get(m) ?? 0) < now);
  return free.length ? [...free, ...all.filter((m) => !free.includes(m))] : all;
}

/** The first model in the chain (what the UI shows before any call is made). */
export function geminiModel(): string {
  return geminiModels()[0];
}

class GeminiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** For 429: how long until the quota resets, ms (from the API's RetryInfo). */
    readonly retryAfterMs = 0,
  ) {
    super(message);
  }
  /** Busy, rate-limited, unavailable or server error: worth trying another model. */
  get retryable() {
    return [404, 429, 500, 502, 503, 504].includes(this.status);
  }
}

async function call(model: string, body: Record<string, unknown>, timeoutMs = 20_000): Promise<GeminiContent> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("GEMINI_API_KEY is not set");
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    throw new GeminiError(`${model} did not answer in ${Math.round(timeoutMs / 1000)} s (${e instanceof Error ? e.name : "error"})`, 504);
  }
  if (!res.ok) {
    const text = await res.text();
    let msg = text.slice(0, 200);
    let retryAfterMs = 0;
    try {
      const err = (JSON.parse(text) as { error?: { message?: string; details?: { retryDelay?: string; violations?: { quotaId?: string }[] }[] } }).error;
      const quota = err?.details?.flatMap((d) => d.violations ?? []).find((v) => v.quotaId)?.quotaId;
      msg = quota ? `quota ${quota}` : (err?.message?.slice(0, 200) ?? msg);
      const delay = err?.details?.find((d) => d.retryDelay)?.retryDelay;
      if (delay) retryAfterMs = Number.parseFloat(delay) * 1000;
    } catch {}
    throw new GeminiError(`${model} ${res.status}: ${msg}`, res.status, retryAfterMs);
  }
  const json = (await res.json()) as { candidates?: { content?: GeminiContent; finishReason?: string }[] };
  const content = json.candidates?.[0]?.content;
  if (!content?.parts) throw new GeminiError(`${model} returned no content (${json.candidates?.[0]?.finishReason ?? "no candidate"})`, 502);
  return { role: "model", parts: content.parts };
}

/** A visitor is waiting on /try: past this, the page shows what code alone can say. */
const QUICK_BUDGET_MS = 30_000;
const QUICK_CALL_MS = 14_000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Run the whole agent conversation on one model; if that model is busy or unavailable,
 * start again on the next one (thought signatures cannot move between models).
 */
export async function runAgent<T>(opts: Parameters<typeof runAgentOn>[1]): Promise<{ answer: T; trace: ToolCallTrace[]; model: string }> {
  const errors: string[] = [];
  const deadline = opts.quick ? Date.now() + QUICK_BUDGET_MS : Infinity;
  for (const model of geminiModels()) {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (Date.now() >= deadline) throw new Error(`Gemini took too long: ${errors.join(" | ")}`);
      try {
        return await runAgentOn<T>(model, opts, deadline);
      } catch (e) {
        // 400: this model may not know the "think less" setting; the next one may.
        if (e instanceof GeminiError && (e.retryable || (opts.quick && e.status === 400))) {
          errors.push(e.message);
          if (e.status !== 404) busyUntil.set(model, Date.now() + Math.max(BUSY_MS, e.retryAfterMs));
          if (e.status === 503 && attempt === 0 && errors.length === 1) {
            await sleep(1500);
            continue;
          }
          break;
        }
        throw e;
      }
    }
  }
  throw new Error(`All Gemini models were busy or unavailable: ${errors.join(" | ")}`);
}

/**
 * Run a tool-using conversation, then ask for a final JSON answer that matches `schema`.
 * Tools are plain functions; every call is traced so the UI can show it.
 */
async function runAgentOn<T>(model: string, opts: {
  system: string;
  prompt: string;
  tools?: { decl: FunctionDeclaration; run: (args: Record<string, unknown>) => unknown }[];
  schema: Record<string, unknown>;
  images?: { mimeType: string; data: string }[];
  maxToolCalls?: number;
  /** Someone is waiting: think less, and answer right after the checks have run. */
  quick?: boolean;
}, deadline = Infinity): Promise<{ answer: T; trace: ToolCallTrace[]; model: string }> {
  const thinking = opts.quick ? { thinkingConfig: { thinkingLevel: "LOW" } } : {};
  const ask = (body: Record<string, unknown>) => call(model, body, opts.quick ? Math.max(1_000, Math.min(QUICK_CALL_MS, deadline - Date.now())) : undefined);
  const trace: ToolCallTrace[] = [];
  const userParts: GeminiPart[] = [{ text: opts.prompt }];
  for (const img of opts.images ?? []) userParts.push({ inlineData: img });
  const contents: GeminiContent[] = [{ role: "user", parts: userParts }];
  const system = { parts: [{ text: opts.system }] };
  const tools = opts.tools ?? [];
  const max = opts.maxToolCalls ?? 8;

  if (tools.length > 0) {
    for (let round = 0; round < max; round++) {
      const reply = await ask({
        systemInstruction: system,
        contents,
        tools: [{ functionDeclarations: tools.map((t) => t.decl) }],
        generationConfig: { temperature: 0.2, ...thinking },
      });
      contents.push(reply);
      const calls = reply.parts.filter((p) => p.functionCall);
      if (calls.length === 0) break;
      const responses: GeminiPart[] = [];
      for (const p of calls) {
        const name = p.functionCall!.name;
        const args = p.functionCall!.args ?? {};
        const tool = tools.find((t) => t.decl.name === name);
        let result: unknown;
        try {
          result = tool ? tool.run(args) : { error: `unknown tool ${name}` };
        } catch (e) {
          result = { error: e instanceof Error ? e.message : String(e) };
        }
        trace.push({ name, args, result });
        responses.push({ functionResponse: { name, response: { result } } });
      }
      contents.push({ role: "user", parts: responses });
      if (trace.length >= max) break;
      if (opts.quick && !trace.slice(-calls.length).some((t) => typeof t.result === "object" && t.result !== null && "error" in t.result)) break;
    }
    contents.push({ role: "user", parts: [{ text: "Now give your final answer as JSON matching the schema. Quote only numbers you were given." }] });
  }

  const final = await ask({
    systemInstruction: system,
    contents,
    generationConfig: { temperature: 0.2, ...thinking, responseMimeType: "application/json", responseSchema: opts.schema },
  });
  const text = final.parts.map((p) => p.text ?? "").join("").trim();
  let answer: T;
  try {
    answer = JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, "")) as T;
  } catch {
    throw new GeminiError(`${model} did not return valid JSON`, 502);
  }
  return { answer, trace, model };
}
