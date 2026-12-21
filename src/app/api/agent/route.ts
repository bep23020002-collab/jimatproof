import { NextResponse } from "next/server";
import { type StepResult, explain, identify, plan } from "@/lib/agent/steps";
import { canWrite, loadExperiment, saveExperiment } from "@/lib/experiment";
import { allowCall } from "@/lib/ratelimit";
import { getState } from "@/lib/state";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** A failed Gemini call must not replace an earlier Gemini answer with a template. */
function keepPrevious(r: StepResult<unknown>, prev: StepResult<unknown> | undefined): boolean {
  return r.source === "template" && Boolean(r.fallbackReason?.startsWith("Gemini call failed")) && prev?.source === "gemini";
}

export async function POST(req: Request) {
  if (!canWrite())
    return NextResponse.json(
      {
        error:
          "Live agent runs are off in the public demo: Gemini's free tier allows 20 requests per model per day. Every result on this page is a recorded run on the real meter data; run JimatProof locally with your own key to re-run it.",
      },
      { status: 403 },
    );
  const { step } = (await req.json().catch(() => ({}))) as { step?: string };
  if (!allowCall()) return NextResponse.json({ error: "Too many agent runs this hour — try again later." }, { status: 429 });
  const state = getState();
  const exp = loadExperiment();
  const now = new Date().toISOString();
  let result: unknown;
  if (step === "identify") {
    const r = await identify(state.facts, exp.applianceConfirmed);
    if (keepPrevious(r, exp.identify)) return NextResponse.json({ result: r, saved: false, keptPrevious: true });
    exp.identify = { ...r, ownerNotes: exp.household.notes };
    exp.log.push({ at: now, text: `Agent identified the load (${r.source}).` });
    result = r;
  } else if (step === "plan") {
    if ((exp.identify?.output.conflicts ?? []).length > 0)
      return NextResponse.json(
        { error: "The meter and the owner disagree. Settle it first: update the household notes, then identify again." },
        { status: 409 },
      );
    if (exp.plan?.approvedAt) return NextResponse.json({ error: "A plan is already approved." }, { status: 409 });
    const r = await plan(state.facts);
    if (keepPrevious(r, exp.plan)) return NextResponse.json({ result: r, saved: false, keptPrevious: true });
    exp.plan = r; // a new plan replaces the old one and clears approval
    exp.explain = undefined;
    exp.log.push({ at: now, text: `Agent proposed: ${r.output.action} (${r.source}).` });
    result = r;
  } else if (step === "explain") {
    if (!exp.plan?.doneAt || !state.mvUse) return NextResponse.json({ error: "Nothing to explain yet: make the change first." }, { status: 400 });
    const r = await explain(state.facts, exp.plan.output.action, state.mvUse, state.mv);
    if (keepPrevious(r, exp.explain)) return NextResponse.json({ result: r, saved: false, keptPrevious: true });
    exp.explain = r;
    exp.log.push({ at: now, text: `Agent explained the result (${r.source}).` });
    result = r;
  } else {
    return NextResponse.json({ error: "step must be identify, plan or explain" }, { status: 400 });
  }
  const saved = canWrite();
  if (saved) saveExperiment(exp);
  return NextResponse.json({ result, saved });
}
