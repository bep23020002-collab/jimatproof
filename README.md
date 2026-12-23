# JimatProof: real saving, or luck?

**For 29 days the owner changed nothing on this air conditioner. Compare any date before and after, and the total still "saved" 10% or more in 23 of 61 comparisons. JimatProof: 0.**

*Jimat* means "save" in Malay. JimatProof is an AI agent on a real ESP32 power meter that tells a real energy saving from luck. Type what someone told you ("this plug cut its power by 30%"), Gemini picks the right test, code runs it on the meter's readings, and the meter decides.

The meter (GridGuard: ESP32-WROOM-32 + PZEM-004T) is on the shared living-room air conditioner of a student rental house in Sibu, Sarawak.

| | Total electricity | JimatProof |
|---|---|---|
| **29 days (24 Nov to 22 Dec), nothing changed:** false savings | 23 of 61 | **0 of 61** |
| Real 20% cut in power put in by code, week against week: seen | 13 of 16 | **16 of 16** |
| **Exam: 18 days in September the rules had never seen:** false savings | 11 of 33 | **0 of 33** |
| Real 20% cut, week against week: seen | 4 of 5 | **5 of 5** |

The rules were tuned on the first record, so they were committed first and the September readings were run after that, once; the times are in the experiment log ([`scripts/held-out.ts`](scripts/held-out.ts)). No change to the appliance is on record for that month, but nobody was watching for one either.

**Most of the gain is where it looks.** People change how long they run things; a better machine changes how much power it draws. JimatProof compares the power in each use, not the total. On the same measure, plain averages are already good for power (9 false savings in 333 tests, JimatProof 1) and poor for running time (140 and 12) and energy per use (149 and 18). There the luck check has a price: it sees only 2 and 3 of 16 real 20% cuts, so JimatProof cannot prove a timer yet. 177 combinations had fewer than 3 uses on a side and were left out for both. Comparisons that share days are not independent, so these are results from one meter, not a general error rate. Code and definitions: [`src/lib/audit.ts`](src/lib/audit.ts).

![How JimatProof works: GridGuard meter → Google Drive → code and Gemini → verdict](public/architecture.svg)

## Why it matters

Air conditioners are now in 68.8% of Malaysian homes and 60.6% of homes in Sarawak ([DOSM, 2024](https://www.dosm.gov.my/portal-main/release-document-log?release_document_id=18490)); in a UNEP United for Efficiency survey of 15 Malaysian homes they used 41% of household electricity ([U4E, 2024](https://united4efficiency.org/wp-content/uploads/2024/03/AC-Market-Assessment-Report_Final_240518.pdf)). Savings claims are rarely checked: Malaysia's Energy Commission says it has never approved any "energy-saving device", because studies found they do not cut bills as sellers claim ([ST](https://www.st.gov.my/has-any-energy-saving-device-esd-been-approved-energy-commission)), and a randomised study of about 30,000 homes found projected savings were more than three times the actual savings ([Fowlie, Greenstone & Wolfram, 2018](https://doi.org/10.1093/qje/qjy005)). Shared rentals add a split incentive: occupants who don't pay the bill have little reason to save, and only individual metering lets savings be checked on actual rather than predicted numbers ([EU JRC, 2017](https://publications.jrc.ec.europa.eu/repository/bitstream/JRC101251/ldna28058enn.pdf)). That is exactly our living room — and students renting off campus are common enough that Sarawak issued off-campus housing guidelines for its state universities, including mine ([FMT, 2025](https://www.freemalaysiatoday.com/category/nation/2025/06/27/new-guidelines-to-ensure-safe-clean-off-campus-housing-in-sarawak)).

## What it does

1. **Identify** — Gemini names the appliance from its power signature (step size, run lengths, thermostat pauses, time of day) and **checks it against what people say**. When the owner and the meter disagree, the agent lists the evidence and asks; it does not pick a side, and it proposes nothing until the disagreement is settled. A deterministic rule also flags a named inverter model on a load that looks fixed-speed. Every correction stays on the record.
2. **Price** — deterministic code prices it on the real tariff: SEB Tariff D (Sarawak) charges the *whole month* at one band rate; TNB's July 2025 tariff and a flat landlord sub-meter rate are supported too. Here the landlord pays, so the cost is shown as a range on the landlord's SEB bill (the house total is not published), next to what it would cost on the tenants' 35 sen/kWh sub-meter rate. The monthly pace averages each part of the day over the days whose readings cover it.
3. **Propose** — Gemini calls deterministic tools (every use with its outdoor temperature, saving estimates on the real bill) and proposes **one** change, how the meter will check it, and how many days that needs. It can draft a message for the people who use the appliance; it never sends anything.
4. **Approve and change** — only people act on the appliance. The agent never switches it.
5. **Verify** — every use after a change is compared with normal uses **at the same outdoor temperature** (hourly weather for Sibu), and a permutation test that shuffles whole days says how often chance alone would look this good. "Verified" needs a median at least 10% lower on at least two days.
6. **Does the checker cheat?** — the whole method is run where **nothing changed** (it must not claim a saving) and with **cuts put in by code** (it must see them), next to what a plain before/after comparison says about the same readings. None of this is presented as a saving.

### The house (29 days, 24 Nov to 22 Dec 2026)

- About 3.57 kWh a day (107 kWh a month at that pace): 37% in the daytime, 28% in the evening, 36% late at night, at about 895 W while running.
- About RM14.46–27.31 a month on the landlord's SEB bill; RM37.49 on the tenants' 35 sen/kWh sub-meter rate.
- Weeks rebuilt from the real days: a 20% cut in power over the whole day is caught 85% of the time with 7 days (before and after together) and every time with 14. For the daytime alone it needs 14 days.
- Readings finer than the hour, and all readings before 19 Dec, stay private; only aggregates in `data/earlier-readings-summary.json` are published, made by `scripts/earlier-readings.ts`.
- **No change was made during the hackathon** (the owner chose not to ask his housemates to change the shared air conditioner), **so no saving is claimed.**

## What is real

- **Meter:** GridGuard 001, an ESP32 power meter built by the author as his final-year project, logging about every 10 s to Google Drive. **Only hourly totals are published** ([`data/public/hourly/`](data/public/hourly/), from 19 Dec 2026): the 10-second readings would show when the housemates are home, so they stay private, like the earlier readings from 24 Nov. Every result on the page was computed from the full readings by `scripts/export-public.ts`, and every use time shown is rounded to the hour.
- **Weather:** hourly temperature, humidity and rain for Sibu from [Open-Meteo](https://open-meteo.com), stored in [`data/weather.json`](data/weather.json).
- **Tariffs:** SEB Tariff D rate table (hosted by the Energy Commission) and TNB's official July 2025 schedule, with the 2026 rules (Sarawak 25% discount, SST, AFA, EEI). The formulas are unit-tested against published worked examples (SEB 1,200 kWh = RM386.88 before the discount; TNB 1,200 kWh in April 2026 = RM567.95). Sources are cited in [`src/lib/tariff.ts`](src/lib/tariff.ts).
- **The experiment record** — every agent output, approval, correction and note — is [`data/experiment.json`](data/experiment.json).

## Responsible AI

- **Code does the numbers.** Appliance runs, energy, data coverage, bills, the per-use test and the validation are plain TypeScript with unit tests (`npm test`).
- **Gemini does the judgement**: naming the appliance, spotting where people and the meter disagree, choosing a change that fits the household, explaining results.
- **Number guard.** Every figure Gemini writes is checked against the numbers code computed (exactly or rounded); if one is missing, the answer is rejected and kept in a guard log, and it never replaces an accepted answer. It caught a real mistake: Gemini priced a saving at "RM 2.52" using the owner's room rate, although the landlord pays for this unit. It checks where a number comes from, not whether it is used well; recommended settings such as 25 °C are choices, not measurements. A small number with a unit needs a source too, since Gemini once wrote "12 days of normal use" that no check had returned (seen by the author; the rule came after). A second check compares a plan with the proof table: a plan may not claim fewer days than the table needs. It caught the same mistake in 7 runs of the plan step (a 10% cut "proven" in 7 or 14 days), so `estimate_saving` now returns the days itself (`proofFor` in `src/lib/earlier.ts`), and when code says a plan can never be proven, the agent gets one chance to change its idea.
- **People stay in the loop — and the meter checks them.** The meter corrected the owner twice ("only at night"; "it's my room's inverter unit"). When the agent took the second claim on trust, that was fixed with a deterministic signature check. All of it is on the record.
- **No invented savings.** Projections are labelled as projections. Only meter data counts as proof, and the verifier is shown failing to claim savings on days when nothing changed.
- **Privacy.** Gemini receives summaries only — never raw readings. The house's address, the landlord and the house's total bill are not published. The housemates know the meter is there. The published build has no readings finer than the hour: the page, `/try`'s sample house, the experiment record and the recorded Gemini answers all round use times to the hour (a use's start is rounded down and its end up, to whole hours). Before the repository was made public, every commit was cleaned to the same standard (the 10-second readings and minute-level use times taken out); the code and the commit dates were kept, so the log still shows what was built when, from the first commit on 21 Dec 2026.
- **Quota-aware.** Gemini's free tier allows 20 requests per model per day, so the agent falls back across models, never lets a failed call overwrite an earlier answer, and the public demo shows recorded runs instead of live ones.

## Verdict display (new hardware)

[`firmware/verdict_display`](firmware/verdict_display) turns an ESP32 and a 128x64 OLED into a desk version of "Real saving, or luck?": it shows a comparison, you press BOOT, it shows the verdict. The rounds are built in, or come from the site (`/data/rounds`) over Wi-Fi. It is separate from the GridGuard meter, runs on USB power only, and never touches mains wiring. It compiles with `arduino-cli compile --fqbn esp32:esp32:esp32 firmware/verdict_display`; it has not been run on a board yet.

## Try it on your own data

`/try` checks claims about any appliance from a CSV with a `timestamp` column and a watts column (GridGuard, Shelly, Tuya and most smart-plug exports), in the browser: "it only runs at night", "it is an inverter", "each use runs longer when it is hotter" (needs weather), and "a change I made cut its use" (pick the time). It also shows how many days of data it would take to prove a 20% cut. "Load the sample house" uses the real readings, and `/try?claim=...` opens it with a claim already asked.

**Ask Gemini** (`/api/try`): type any claim. Gemini turns it into one of six fixed checks (`check_time_share`, `check_night_only`, `check_inverter`, `check_hotter`, `check_change`, `days_to_prove`) and fills in the hours, time or cut size; code runs the check and decides the verdict; Gemini explains it. Its words must pass the number guard, and a code rule checks that the kind of test matches the claim's wording ("nobody / never / off" must be tested as "never"). Only a summary and the list of uses are sent to the server, never the raw readings. The key stays on the server; live runs are capped (`TRY_AI_DAILY_LIMIT`, default 12 a day, and 4 per visitor per hour), repeated questions are cached, and the sample house has recorded runs in `data/try-ai-recorded.json`. Without a key, or when the cap is reached, the page shows the code-only result and says why.

Small appliances work too: "on" means 50 W above standby, or 30% of the way to the appliance's high readings for small loads (never under 5 W), so a 45 W fan is detected and an air conditioner keeps the 50 W rule.

## How the luck check works, and how it was wrong

Each use after a change is compared with normal uses (adjusted for outdoor temperature when the normal uses show a clear link with it). The luck check is a one-sided rank test: if the change did nothing, how often would relabelling the days as "before" and "after" give a gap at least this large? Every relabelling is tried when there are at most 20,000, otherwise a seeded sample.

Until 23 Dec 2026 it shuffled single uses. An audit of the checker itself found 65 false savings in 999 pretend changes: uses on one day share the weather and the people at home, so they are not separate evidence. Shuffling whole days cut that to 31. It also means a short test cannot be called proven: with four days before and two after, luck alone looks at least that good 7% of the time.

A drop under 10% is never called a saving. 5% was tried and dropped, because it "found" 5 false savings in 34 pretend daytime changes instead of 0. The price is that a true 10% cut lands on either side of the line about half the time.

## Built before vs during the hackathon

| | |
|---|---|
| **Before** (reused as a data source) | GridGuard ESP32 meter hardware, firmware and its Google Drive logging (the author's final-year project). |
| **During** (new, first commit 21 Dec 2026; the development history is in the commit log and the time-stamped experiment log in `data/experiment.json`) | Everything in this repository: appliance detection, tariff engine, per-use and per-day verification with weather adjustment, placebo and detection tests, the Gemini agent and its tools, the number guard, the dashboard. |

Tools used: Next.js, React, TypeScript, Vitest, Google Gemini API (gemini-3.8-flash, gemini-3-flash-preview, gemini-3.5-flash and gemini-3.5-flash-lite in turn, whichever is free; each answer names its model), Open-Meteo, Google Drive (GridGuard's log), Vercel. Hardware (existing): ESP32-WROOM-32, PZEM-004T. The code was written with **Claude Code** (Anthropic) as an AI pair programmer. The demo video uses ffmpeg, a headless Chromium (Playwright's chrome-headless-shell) for screenshots, a Python assembly script and an AI voice-over (macOS text-to-speech).

## Run it

```bash
npm install
cp .env.example .env.local   # add GEMINI_API_KEY (Google AI Studio); without it the agent uses labelled templates
npm run dev                  # http://localhost:3000
npm test
```

How the public build is made: the raw readings live in the git-ignored `data/private/` (recent days in `data/private/recent/`). `npx vite-node scripts/export-public.ts` computes everything from them and writes the page state, the `/try` sample and hourly totals to `data/public/`, with every use time rounded to the hour. With no raw readings in `data/telemetry/`, the app serves `data/public/`.

Add a day of readings from GridGuard's daily log (a Google Sheet in Google Drive, downloaded as CSV), and refresh the weather:

```bash
npx vite-node scripts/import-telemetry.ts -- --recent export.csv   # raw readings stay in data/private/recent/
NODE_USE_ENV_PROXY=1 npx vite-node scripts/fetch-weather.ts -- 7
npx vite-node scripts/export-public.ts                             # hourly, hour-rounded public data
```

Any CSV with a `timestamp` column and an `active_power` (watts) column works.

## Limitations

- One meter, one appliance, 29 days. The checker's detection power grows with more days; the page shows how much it can see today. Pretend changes share days, so they are a sanity check, not a formal error rate.
- The number guard checks provenance, not meaning.
- No change was made in the hackathon window, so the full loop (approve → change → verified saving) has not been completed on real data yet.
- The meter goes offline for some hours at night; days with less than 80% of readings are left out of comparisons and the page says so.
- Costs to the landlord are a range because the house's total use is not published.

## Licence

MIT
