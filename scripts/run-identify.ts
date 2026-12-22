// Re-run the agent's identify step without a server (same rules as /api/agent): only an answer from
// Gemini that passed the code checks and agrees with the meter replaces the recorded one;
// rejections go to the guard log.
//   npx vite-node scripts/run-identify.ts
import fs from "node:fs";
import path from "node:path";

// Load GEMINI_API_KEY from .env.local without printing it.
const envFile = path.join(__dirname, "..", ".env.local");
if (fs.existsSync(envFile))
  for (const line of fs.readFileSync(envFile, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }

const { identify } = await import("../src/lib/agent/steps");
const { loadExperiment, saveExperiment } = await import("../src/lib/experiment");
const { getState } = await import("../src/lib/state");

const exp = loadExperiment();
const r = await identify(getState().facts, exp.applianceConfirmed);
const now = new Date().toISOString();
if (r.source === "gemini" && r.output.conflicts.length === 0) {
  exp.identify = { ...r, ownerNotes: exp.household.notes };
  exp.log.push({ at: now, text: `Agent identified the load (${r.source}).` });
  saveExperiment(exp);
  console.log("saved: gemini", r.model, JSON.stringify(r.output));
} else if (r.source === "template-guard") {
  exp.guardLog = [...(exp.guardLog ?? []), { at: r.at, step: "identify", model: r.model, unknown: r.fallbackReason ?? "", draft: r.rejected }];
  saveExperiment(exp);
  console.log("rejected by a code check; previous answer kept:", r.fallbackReason);
} else {
  console.log("not saved:", r.source, (r.fallbackReason ?? "").slice(0, 200), JSON.stringify(r.output.conflicts));
}
