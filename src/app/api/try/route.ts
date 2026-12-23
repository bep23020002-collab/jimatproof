import { NextResponse } from "next/server";
import { type TryResult, parseTryInput, runTryAgent } from "@/lib/agent/tryAgent";
import { geminiConfigured } from "@/lib/agent/gemini";
import { loadEarlier } from "@/lib/earlier";
import { canWrite } from "@/lib/experiment";
import { cached, findRecorded, remember, saveRecorded, takeLiveRun, tryKey } from "@/lib/tryStore";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  const text = await req.text();
  if (text.length > 400_000) return NextResponse.json({ error: "Request too large." }, { status: 413 });
  let input;
  let question: string | null = null;
  let sample = false;
  let live = false;
  try {
    const body = JSON.parse(text) as { input?: unknown; question?: unknown; sample?: unknown; live?: unknown };
    input = parseTryInput(body.input);
    question = typeof body.question === "string" && body.question.trim() ? body.question.trim().slice(0, 300) : null;
    sample = body.sample === true;
    live = body.live === true;
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Bad request." }, { status: 400 });
  }
  const earlier = sample ? loadEarlier() : null;
  const long = earlier ? { changes: earlier.changes, provable: earlier.provable, record: earlier.record, days: earlier.days } : undefined;
  const key = tryKey(input, question);
  const hit = cached(key);
  if (hit) return NextResponse.json({ ...hit, cached: true });

  const recorded = findRecorded(key);
  const fromRecord = (reason: string): TryResult => ({ ...recorded!.result, source: "recorded", reason, recordedAt: recorded!.result.at });

  // A recorded run on the same data and question is shown first, to save the free quota;
  // the visitor can ask for a new live run.
  if (recorded && !live) return NextResponse.json(fromRecord("A recorded live run on the same data and question, shown first to save Gemini's free quota."));

  if (!geminiConfigured()) {
    if (recorded) return NextResponse.json(fromRecord("No Gemini API key on this server, so this is a recorded live run on the same data and question."));
    return NextResponse.json({ ...(await runTryAgent(input, question)) });
  }
  const ip = (req.headers.get("x-forwarded-for") ?? "local").split(",")[0].trim();
  const blocked = takeLiveRun(ip);
  if (blocked) {
    if (recorded) return NextResponse.json(fromRecord(`${blocked} Showing a recorded live run on the same data and question.`));
    const r: TryResult = { source: "code-only", question, answer: null, verdict: null, check: null, reason: blocked, at: new Date().toISOString() };
    return NextResponse.json(r);
  }
  const r = await runTryAgent(input, question, long);
  if (r.source === "gemini") {
    remember(key, r);
    if (sample && canWrite()) saveRecorded({ key, question, result: r });
    return NextResponse.json(r);
  }
  if (recorded && !r.rejected) return NextResponse.json(fromRecord(`${r.reason ?? "The live call failed."} Showing a recorded live run on the same data and question.`));
  return NextResponse.json(r);
}
