import fs from "node:fs";
import path from "node:path";
import type { SwitchReport } from "./switchback";

/** The switchback test (docs/switchback-plan.md), once it has been run. Null until then, and the page shows nothing. */
export function loadSwitch(): SwitchReport | null {
  const file = path.join(process.cwd(), "data", "switchback.json");
  return fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, "utf8")) as SwitchReport) : null;
}
