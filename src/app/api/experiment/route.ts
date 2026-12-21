import { NextResponse } from "next/server";
import { canWrite, loadExperiment, saveExperiment } from "@/lib/experiment";
import type { ApplianceSpec } from "@/lib/spec";

export const dynamic = "force-dynamic";

type Body =
  | { op: "approve" }
  | { op: "done"; at?: string }
  | { op: "undo-done" }
  | { op: "household"; monthKwh: number; monthKwhSource: string; tariff: "seb-d" | "tnb-2025" | "flat"; flatSenPerKwh?: number; notes: string; meterPayer?: "owner" | "landlord" }
  | { op: "confirm-appliance"; text: string }
  | { op: "note"; text: string }
  | { op: "clear-plan"; reason: string }
  | { op: "correct"; ownerSaid: string; ownerNow: string }
  | { op: "correct-agent"; agentSaid: string; ownerSaid: string }
  | { op: "spec"; spec: ApplianceSpec }
  | { op: "clear-spec"; reason: string }
  | { op: "monitor-only"; reason: string }
  | { op: "correction-followup"; index: number; text: string };

export async function POST(req: Request) {
  if (!canWrite()) return NextResponse.json({ error: "This public demo is read-only. Run JimatProof locally to run your own experiment." }, { status: 403 });
  const body = (await req.json()) as Body;
  const exp = loadExperiment();
  const now = new Date().toISOString();
  switch (body.op) {
    case "approve":
      if (!exp.plan) return NextResponse.json({ error: "No plan to approve." }, { status: 400 });
      exp.plan.approvedAt = now;
      exp.log.push({ at: now, text: "Owner approved the plan." });
      break;
    case "done": {
      if (!exp.plan?.approvedAt) return NextResponse.json({ error: "Approve the plan first." }, { status: 400 });
      const at = body.at && !Number.isNaN(Date.parse(body.at)) ? new Date(body.at).toISOString() : now;
      exp.plan.doneAt = at;
      exp.log.push({ at: now, text: `Owner made the change (${at}).` });
      break;
    }
    case "undo-done":
      if (exp.plan) exp.plan.doneAt = undefined;
      exp.log.push({ at: now, text: "Owner undid 'change made'." });
      break;
    case "household":
      exp.household = {
        tariff: body.tariff === "tnb-2025" || body.tariff === "flat" ? body.tariff : "seb-d",
        flatSenPerKwh: body.tariff === "flat" ? Math.max(1, Math.min(200, Number(body.flatSenPerKwh) || 35)) : undefined,
        monthKwh: Math.max(1, Math.min(5000, Number(body.monthKwh) || 300)),
        monthKwhSource: String(body.monthKwhSource || "").slice(0, 200),
        notes: String(body.notes || "").slice(0, 600),
        meterPayer: body.meterPayer === "landlord" ? "landlord" : "owner",
      };
      exp.log.push({ at: now, text: "Owner updated household details." });
      break;
    case "confirm-appliance":
      exp.applianceConfirmed = String(body.text || "").slice(0, 120) || null;
      exp.log.push({ at: now, text: `Owner confirmed the appliance: ${exp.applianceConfirmed}.` });
      break;
    case "correct": {
      // The owner revises what they told the agent after seeing the meter's evidence.
      const meterShowed = exp.identify?.output.conflicts ?? [];
      exp.corrections = [
        ...(exp.corrections ?? []),
        { at: now, kind: "meter-corrects-owner", ownerSaid: String(body.ownerSaid).slice(0, 300), meterShowed, ownerNow: String(body.ownerNow).slice(0, 300) },
      ];
      exp.log.push({ at: now, text: `Owner corrected their account: “${String(body.ownerNow).slice(0, 200)}”` });
      break;
    }
    case "correct-agent":
      exp.corrections = [
        ...(exp.corrections ?? []),
        { at: now, kind: "owner-corrects-agent", agentSaid: String(body.agentSaid).slice(0, 300), ownerSaid: String(body.ownerSaid).slice(0, 300), meterShowed: [], ownerNow: String(body.ownerSaid).slice(0, 300) },
      ];
      exp.log.push({ at: now, text: `Owner corrected the agent: “${String(body.ownerSaid).slice(0, 200)}”` });
      break;
    case "spec":
      exp.spec = body.spec;
      exp.log.push({ at: now, text: `Added the published specification for ${body.spec.model} (${body.spec.source}).` });
      break;
    case "monitor-only":
      exp.monitorOnly = { since: now, reason: String(body.reason || "").slice(0, 300) };
      exp.log.push({ at: now, text: `Monitor only: ${exp.monitorOnly.reason}` });
      break;
    case "clear-spec":
      exp.spec = undefined;
      exp.log.push({ at: now, text: `Published spec removed: ${String(body.reason || "").slice(0, 200)}` });
      break;
    case "correction-followup": {
      const c = exp.corrections?.[body.index];
      if (!c) return NextResponse.json({ error: "No such correction." }, { status: 400 });
      c.followUp = String(body.text || "").slice(0, 400);
      exp.log.push({ at: now, text: `Follow-up added to an earlier correction: ${c.followUp}` });
      break;
    }
    case "clear-plan":
      if (exp.plan?.approvedAt) return NextResponse.json({ error: "An approved plan cannot be cleared." }, { status: 409 });
      exp.plan = undefined;
      exp.explain = undefined;
      exp.log.push({ at: now, text: `Unapproved plan withdrawn: ${String(body.reason || "").slice(0, 200)}` });
      break;
    case "note":
      exp.log.push({ at: now, text: String(body.text || "").slice(0, 300) });
      break;
    default:
      return NextResponse.json({ error: "unknown op" }, { status: 400 });
  }
  saveExperiment(exp);
  return NextResponse.json({ ok: true });
}
