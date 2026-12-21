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

export function geminiModel(): string {
  return process.env.GEMINI_MODEL || "gemini-2.5-flash";
}

async function call(body: Record<string, unknown>): Promise<GeminiContent> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("GEMINI_API_KEY is not set");
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(geminiModel())}:generateContent`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(45_000),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Gemini ${res.status}: ${text.slice(0, 300)}`);
  }
  const json = (await res.json()) as { candidates?: { content?: GeminiContent }[] };
  const content = json.candidates?.[0]?.content;
  if (!content?.parts) throw new Error("Gemini returned no content");
  return { role: "model", parts: content.parts };
}

/**
 * Run a tool-using conversation, then ask for a final JSON answer that matches `schema`.
 * Tools are plain functions; every call is traced so the UI can show it.
 */
export async function runAgent<T>(opts: {
  system: string;
  prompt: string;
  tools?: { decl: FunctionDeclaration; run: (args: Record<string, unknown>) => unknown }[];
  schema: Record<string, unknown>;
  images?: { mimeType: string; data: string }[];
  maxToolCalls?: number;
}): Promise<{ answer: T; trace: ToolCallTrace[]; model: string }> {
  const trace: ToolCallTrace[] = [];
  const userParts: GeminiPart[] = [{ text: opts.prompt }];
  for (const img of opts.images ?? []) userParts.push({ inlineData: img });
  const contents: GeminiContent[] = [{ role: "user", parts: userParts }];
  const system = { parts: [{ text: opts.system }] };
  const tools = opts.tools ?? [];
  const max = opts.maxToolCalls ?? 8;

  if (tools.length > 0) {
    for (let round = 0; round < max; round++) {
      const reply = await call({
        systemInstruction: system,
        contents,
        tools: [{ functionDeclarations: tools.map((t) => t.decl) }],
        generationConfig: { temperature: 0.2 },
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
    }
    contents.push({ role: "user", parts: [{ text: "Now give your final answer as JSON matching the schema. Quote only numbers you were given." }] });
  }

  const final = await call({
    systemInstruction: system,
    contents,
    generationConfig: { temperature: 0.2, responseMimeType: "application/json", responseSchema: opts.schema },
  });
  const text = final.parts.map((p) => p.text ?? "").join("").trim();
  const answer = JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, "")) as T;
  return { answer, trace, model: geminiModel() };
}
