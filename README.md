# JimatProof

**An energy agent that suggests one change — then proves, with your own meter, whether it saved money.**

*Jimat* means "save" in Malay. Energy-saving tips are everywhere; what nobody gets is proof that *their* change saved *their* money. JimatProof closes that loop on a real power meter in a home in Sibu, Sarawak:

1. **Identify** — Gemini names the appliance on the circuit from its power signature (step size, run lengths, thermostat pauses, time of day), and reads a photo of its rating label to check the meter agrees.
2. **Price** — deterministic code prices it on the real tariff: SEB Tariff D (Sarawak) charges the *whole month* at one band rate, so a few kWh can move every unit into a cheaper band. TNB's July 2025 tariff is supported too.
3. **Propose** — Gemini, calling deterministic tools (window averages, every use with outdoor temperature, saving estimates on the real bill), picks **one** change that fits the household's routine.
4. **Approve** — nothing happens until the owner approves.
5. **Change** — the owner makes the change (the meter's relay is deliberately not used).
6. **Verify** — every use after the change is compared with normal uses **at the same outdoor temperature** (hourly weather for Sibu), and a permutation test says how often chance alone would look this good. It says "Verified" only when uses are clearly lower on at least two days. When it did not work, it says so.

## What is real

- **Meter:** GridGuard 001, an ESP32 power meter (the author's final-year project) on an air-conditioner circuit, logging about every 10 s to Google Drive. Readings from 19 Dec 2026 onward are in [`data/telemetry/`](data/telemetry/) (timestamp and watts only) and downloadable from the app.
- **Weather:** hourly temperature, humidity and rain for Sibu from [Open-Meteo](https://open-meteo.com), stored in [`data/weather.json`](data/weather.json).
- **Tariffs:** SEB Tariff D rate table (hosted by the Energy Commission) and TNB's official July 2025 schedule, with the 2026 rules (Sarawak 25% discount, SST, AFA, EEI). Formulas are unit-tested against published worked examples (SEB 1,200 kWh = RM386.88 before discount; TNB 1,200 kWh in April 2026 = RM567.95). Sources are cited in [`src/lib/tariff.ts`](src/lib/tariff.ts).

## Responsible AI

- **Code does the numbers.** Appliance runs, energy, data coverage, bills and the before/after test are plain TypeScript with unit tests (`npm test`).
- **Gemini does the judgement**: naming the appliance, reading the label photo, choosing a change that fits the owner's routine, explaining each result.
- **Number guard.** Every number Gemini writes must already exist in the facts computed by code; otherwise its text is rejected, a template is shown, and the page says why.
- **Privacy.** Gemini receives summaries only — never raw readings. Projections are labelled as projections; only meter data counts as proof. Days with less than 80% of readings are left out and the page says so.
- **Human in the loop.** The agent never acts on the appliance; the owner approves and makes the change.

## Built before vs during the hackathons

| | |
|---|---|
| **Before** (reused as a data source) | GridGuard ESP32 meter hardware, firmware and its Google Drive logging. |
| **During** (new, from 21 Dec 2026) | Everything in this repository: appliance detection, tariff engine, per-use and per-day verification with weather adjustment, the Gemini agent and its tools, the number guard, the dashboard. |

## Run it

```bash
npm install
cp .env.example .env.local   # add GEMINI_API_KEY (Google AI Studio); without it the agent uses labelled templates
npm run dev                  # http://localhost:3000
npm test                     # 32 unit tests
```

Add a day of readings from a GridGuard daily Google Sheet export (CSV):

```bash
npx vite-node scripts/import-telemetry.ts -- export.csv
NODE_USE_ENV_PROXY=1 npx vite-node scripts/fetch-weather.ts -- 7
```

Any CSV with a `timestamp` column and an `active_power` (watts) column works.

## Stack

Next.js 15, TypeScript, hand-drawn SVG charts, Gemini via REST with function calling, Vitest. No database: the experiment record is [`data/experiment.json`](data/experiment.json) and the public demo is read-only.

## Licence

MIT
