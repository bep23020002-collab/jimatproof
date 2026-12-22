# JimatProof

**An energy agent that only claims savings it can prove — with a real meter.**

*Jimat* means "save" in Malay. Energy-saving tips are everywhere. What is rare is **proof**: proof that a change saved energy, and proof that an AI is not making it up.

JimatProof runs on a real ESP32 power meter (GridGuard) on the **shared living-room air conditioner of a student rental house in Sibu, Sarawak**. Everyone in the house uses it, the landlord pays for it, and nobody sees what it costs. Even its owner got it wrong at first: he told the agent the air conditioner runs "only at night". The meter showed most of its energy is used in the daytime — which is how he found out the meter was on the living-room unit, not his own room's.

## What it does

1. **Identify** — Gemini names the appliance from its power signature (step size, run lengths, thermostat pauses, time of day) and **checks it against what people say**. When the owner and the meter disagree, the agent lists the evidence and asks; it does not pick a side, and it proposes nothing until the disagreement is settled. Every correction stays on the record.
2. **Price** — deterministic code prices it on the real tariff: SEB Tariff D (Sarawak) charges the *whole month* at one band rate; TNB's July 2025 tariff and a flat landlord sub-meter rate are supported too. Here the landlord pays, so the cost is shown as a range on the landlord's SEB bill (the house total is not published).
3. **Propose** — Gemini calls deterministic tools (every use with its outdoor temperature, saving estimates on the real bill) and proposes **one** change, how the meter will check it, and how many days that needs. It can draft a message for the people who use the appliance; it never sends anything.
4. **Approve and change** — only people act on the appliance. The agent never switches it.
5. **Verify** — every use after a change is compared with normal uses **at the same outdoor temperature** (hourly weather for Sibu), and a permutation test says how often chance alone would look this good. "Verified" needs a clearly lower median on at least two days.
6. **Prove the verifier** — on the real readings, the verifier is run on days when **nothing changed** (placebo tests: it must not claim a saving) and on real uses with **injected cuts** (detection tests: how small a change it can see with this much data). Both are labelled as method checks, never as savings.

### Results so far (real readings, ⟦19⟧–⟦25⟧ Dec 2026)

- The living-room air conditioner used ⟦X⟧ kWh over ⟦N⟧ days (⟦Y⟧ kWh a month at that pace), ⟦P⟧% of it between 08:00 and 18:00, running at about ⟦895⟧ W.
- On the landlord's SEB bill that is about ⟦RMa⟧–⟦RMb⟧ a month.
- Placebo tests: ⟦k⟧ pretend change days, ⟦0⟧ false savings claimed. Detection: a ⟦15⟧% cut is caught in ⟦m⟧ of ⟦k⟧ runs.
- **No change was made during the hackathon** (the owner chose not to ask his housemates to change the shared air conditioner), **so no saving is claimed.**

## What is real

- **Meter:** GridGuard 001, an ESP32 power meter built by the author as his final-year project, logging about every 10 s to Google Drive. Readings from 19 Dec 2026 on are in [`data/telemetry/`](data/telemetry/) (timestamp and watts only) and downloadable from the app.
- **Weather:** hourly temperature, humidity and rain for Sibu from [Open-Meteo](https://open-meteo.com), stored in [`data/weather.json`](data/weather.json).
- **Tariffs:** SEB Tariff D rate table (hosted by the Energy Commission) and TNB's official July 2025 schedule, with the 2026 rules (Sarawak 25% discount, SST, AFA, EEI). The formulas are unit-tested against published worked examples (SEB 1,200 kWh = RM386.88 before the discount; TNB 1,200 kWh in April 2026 = RM567.95). Sources are cited in [`src/lib/tariff.ts`](src/lib/tariff.ts).
- **The experiment record** — every agent output, approval, correction and note — is [`data/experiment.json`](data/experiment.json).

## Responsible AI

- **Code does the numbers.** Appliance runs, energy, data coverage, bills, the per-use test and the validation are plain TypeScript with unit tests (`npm test`).
- **Gemini does the judgement**: naming the appliance, spotting where people and the meter disagree, choosing a change that fits the household, explaining results.
- **Number guard.** Every number Gemini writes must already exist in the facts computed by code; otherwise its answer is rejected, a template is shown, the rejected draft is kept for inspection, and the page says why.
- **People stay in the loop, in both directions.** The meter corrected the owner ("only at night"), and the owner corrected the agent ("this meter is on the living-room unit"). Both are on the record.
- **No invented savings.** Projections are labelled as projections. Only meter data counts as proof, and the verifier is shown failing to claim savings on days when nothing changed.
- **Privacy.** Gemini receives summaries only — never raw readings. The house's address, the landlord and the house's total bill are not published.
- **Quota-aware.** Gemini's free tier allows 20 requests per model per day, so the agent falls back across models, never lets a failed call overwrite an earlier answer, and the public demo shows recorded runs instead of live ones.

## Built before vs during the hackathons

| | |
|---|---|
| **Before** (reused as a data source) | GridGuard ESP32 meter hardware, firmware and its Google Drive logging (the author's final-year project). |
| **During** (new, first commit 21 Dec 2026) | Everything in this repository: appliance detection, tariff engine, per-use and per-day verification with weather adjustment, placebo and detection tests, the Gemini agent and its tools, the number guard, the dashboard. |

Tools used: Next.js, React, TypeScript, Vitest, Google Gemini API (gemini-3-flash-preview and fallbacks), Open-Meteo, Google Drive (GridGuard's log). The code was written with **Claude Code** (Anthropic) as an AI pair programmer.

## Run it

```bash
npm install
cp .env.example .env.local   # add GEMINI_API_KEY (Google AI Studio); without it the agent uses labelled templates
npm run dev                  # http://localhost:3000
npm test
```

Add a day of readings from a GridGuard daily Google Sheet export (CSV), and refresh the weather:

```bash
npx vite-node scripts/import-telemetry.ts -- export.csv
NODE_USE_ENV_PROXY=1 npx vite-node scripts/fetch-weather.ts -- 7
```

Any CSV with a `timestamp` column and an `active_power` (watts) column works.

## Limitations

- One meter, one appliance, ⟦N⟧ days. The verifier's detection power grows with more days; the page shows how much it can see today.
- No change was made in the hackathon window, so the full loop (approve → change → verified saving) has not been completed on real data yet.
- The meter goes offline for some hours at night; days with less than 80% of readings are left out of comparisons and the page says so.
- Costs to the landlord are a range because the house's total use is not published.

## Licence

MIT
