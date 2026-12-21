import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { readLabel } from "@/lib/agent/steps";
import { canWrite, loadExperiment, saveExperiment } from "@/lib/experiment";
import { allowCall } from "@/lib/ratelimit";
import { getState } from "@/lib/state";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  if (!canWrite()) return NextResponse.json({ error: "This public demo is read-only." }, { status: 403 });
  if (!allowCall()) return NextResponse.json({ error: "Too many runs this hour." }, { status: 429 });
  const form = await req.formData();
  const file = form.get("photo");
  if (!(file instanceof File)) return NextResponse.json({ error: "Attach a photo of the rating label." }, { status: 400 });
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 6_000_000)
    return NextResponse.json({ error: "Use a JPEG, PNG or WebP photo under 6 MB." }, { status: 400 });
  const bytes = Buffer.from(await file.arrayBuffer());
  const state = getState();
  const r = await readLabel(state.facts, { mimeType: file.type, data: bytes.toString("base64") });
  const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
  const rel = `label/rating-label.${ext}`;
  fs.mkdirSync(path.join(process.cwd(), "public", "label"), { recursive: true });
  fs.writeFileSync(path.join(process.cwd(), "public", rel), bytes);
  const exp = loadExperiment();
  exp.label = { ...r, photo: `/${rel}` };
  exp.log.push({ at: new Date().toISOString(), text: `Agent read the rating label (${r.source}): ${r.output.verdict}.` });
  saveExperiment(exp);
  return NextResponse.json({ result: exp.label });
}
