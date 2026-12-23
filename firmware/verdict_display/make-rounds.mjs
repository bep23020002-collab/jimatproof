// node firmware/verdict_display/make-rounds.mjs  -> rounds.h, from the same data the website uses
import { readFileSync, writeFileSync } from "node:fs";
const { rounds } = JSON.parse(readFileSync(new URL("../../data/earlier-readings-summary.json", import.meta.url), "utf8"));
const line = (r) => `  {${r.days}, ${r.plainPct}, ${r.truth === "cut"}, ${Math.round(r.usePct ?? 0)}, ${r.p === null ? -1 : r.p < 0.01 ? 1 : Math.round(r.p * 100)}},`;
writeFileSync(new URL("rounds.h", import.meta.url), `// Made by make-rounds.mjs. {days each side, total % less, real cut?, power per use %, luck % (-1: too few days)}\n#pragma once\nconst Round BUILT_IN[] = {\n${rounds.map(line).join("\n")}\n};\n`);
