// The household's experiment: what the agent proposed, when the owner approved it,
// when they made the change, and the agent's outputs. Stored in data/experiment.json
// and committed, so the public demo shows exactly what happened. Writes only work
// when the app runs locally (the deployed demo is read-only).

import fs from "node:fs";
import path from "node:path";
import type { Explanation, Identification, LabelCheck, PlanWithNumbers, StepResult } from "./agent/steps";
import type { HouseholdInfo } from "./agent/facts";
import { type Window, meterDay, windowById, windowRange } from "./days";
import { addDays } from "./readings";
import type { ApplianceSpec } from "./spec";

/**
 * A correction on the record. "meter-corrects-owner": the owner revised their account after the
 * agent showed meter evidence. "owner-corrects-agent": the owner corrected the agent's guess.
 */
export interface Correction {
  at: string;
  kind?: "meter-corrects-owner" | "owner-corrects-agent";
  ownerSaid: string;
  meterShowed: string[];
  ownerNow: string;
  /** owner-corrects-agent only: what the agent had concluded. */
  agentSaid?: string;
  /** Added later when something learned afterwards changes how this correction should be read. */
  followUp?: string;
}

export interface Experiment {
  household: HouseholdInfo;
  /** What the owner says the metered appliance is. */
  applianceConfirmed: string | null;
  identify?: StepResult<Identification> & { ownerNotes?: string };
  /** Times the meter and the owner disagreed, and how it was settled (kept for the record). */
  corrections?: Correction[];
  label?: StepResult<LabelCheck> & { photo?: string };
  /** The maker's published specification for the model the owner named. */
  spec?: ApplianceSpec;
  plan?: StepResult<PlanWithNumbers> & {
    approvedAt?: string;
    /** When the owner says they made the change. */
    doneAt?: string;
  };
  explain?: StepResult<Explanation>;
  /** Monitor only: the agent proposes, but no change is made (so no saving is claimed). */
  monitorOnly?: { since: string; reason: string };
  /** Every answer the number guard rejected, kept for inspection (it never replaces an accepted answer). */
  guardLog?: { at: string; step: string; model?: string; unknown: string; draft: unknown }[];
  /** Free-form log shown on the page. */
  log: { at: string; text: string }[];
}

const FILE = path.join(process.cwd(), "data", "experiment.json");

export const DEFAULT_EXPERIMENT: Experiment = {
  household: {
    tariff: "seb-d",
    monthKwh: 300,
    monthKwhSource: "example value — replace with the kWh on your latest bill",
    notes: "",
  },
  applianceConfirmed: null,
  log: [],
};

export function canWrite(): boolean {
  return !process.env.VERCEL && process.env.JIMAT_READONLY !== "1";
}

export function loadExperiment(): Experiment {
  if (!fs.existsSync(FILE)) return structuredClone(DEFAULT_EXPERIMENT);
  return { ...structuredClone(DEFAULT_EXPERIMENT), ...(JSON.parse(fs.readFileSync(FILE, "utf8")) as Experiment) };
}

export function saveExperiment(e: Experiment): void {
  if (!canWrite()) throw new Error("This demo is read-only. Run JimatProof locally to change the experiment.");
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(e, null, 2) + "\n");
}

/**
 * The first meter day that fully reflects the change. If the change was made after the
 * measured window had started that day, that day is a transition day and is left out.
 */
export function actionDays(doneAt: string, windowId: string): { actionDay: string; transitionDay: string | null } {
  const t = Date.parse(doneAt);
  const w: Window = windowById(windowId);
  const day = meterDay(t);
  const [from, to] = windowRange(day, w);
  if (t <= from) return { actionDay: day, transitionDay: null };
  // Made after that day's window had ended: that day is still a normal day.
  if (t >= to) return { actionDay: addDays(day, 1), transitionDay: null };
  return { actionDay: addDays(day, 1), transitionDay: day };
}
