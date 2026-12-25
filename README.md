# JimatProof: real saving, or luck?

**Play it: https://jimatproof.vercel.app** (no login, works on a phone) · [Check a claim](https://jimatproof.vercel.app/try) · [Details and evidence](https://jimatproof.vercel.app/details) · [10-minute class sheet](https://jimatproof.vercel.app/teach)

**The front page is a game: sell a "power-saving" plug that does nothing.** Pick 3 days to show the customer until she buys (from 20% less on). Each slip shows one real, rough clue: whether the air conditioner ran longer, about the same or less than in the 3 days before. Days when it ran less used less, so there is a trick to learn, and the hands are arranged for that: the first cannot sell, every later one holds a sale. In 8 of 23 real comparisons of 3 days against 3 days, the total fell by 10% or more (46% at most) with no change on record. Then JimatProof checks you: too early to tell. That is why it never judges a claim by the total: it compares the power drawn in each use, and counts the outdoor temperature when the readings show a link.

**29 days, no change on record, each week against the week before: the total looked like a saving of 10% or more in 6 of 16 overlapping comparisons. JimatProof: 0.** It does not call luck a saving, and it says so when it cannot judge. The 16 overlap: 29 days hold about two separate pairs of weeks. No change to this unit is on record yet, so every "cut" below is simulated by code.

*Jimat* means "save" in Malay. JimatProof is an AI agent on a real ESP32 power meter that asks one question: did the change work, or did you just use it less? Type what someone told you ("this plug cut its power by 30%"), Gemini picks the right test, code runs it on the meter's readings, and the meter decides.

The meter (GridGuard: ESP32-WROOM-32 + PZEM-004T) is on the shared living-room air conditioner of a student rental house in Sibu, Sarawak.

| Week against week | Total electricity | JimatProof |
|---|---|---|
| **29 days (24 Nov to 22 Dec), no change on record:** false savings | 6 of 16 | **0 of 16** |
| 20% less power, put in by code: seen | 13 of 16 | **16 of 16** |
| **18 older days, in September:** false savings | 2 of 5 | **0 of 5** |
| 20% less power, put in by code: seen | 4 of 5 | **5 of 5** |

**Any hour, not just 8 am.** Every second hour of the 29 days was also tried as the moment of change, and the result looked at after 1 to 14 days and at the end of the record. With a week on each side: 0 false savings in 766 looks, and the 20% cut seen in all 766. In September: 0 in 172, and all 172. The one-week rule was made because every false saving in the 29 days had less than a week on a side, so the zero there is by design. September gave no false saving even without the rule (1,383 looks), so it shows that the result holds on other days, not that the rule is needed. These looks share most of their days, so they are a sweep, not separate trials.

**Two habits do most of the work, and they need no AI.** Compare the power in each use, not the total: people change how long they run things, a better machine changes how much power it draws. And wait a week on each side. [`/teach`](src/app/teach/page.tsx) is a printable 10-minute class sheet about them. With both, a plain average of power does as well as JimatProof (0 false savings in 168 tests for each, 16 of 16 cuts seen by each). The luck check matters for running time and energy per use, where plain averages gave 77 and 84 false savings in 168 tests and JimatProof 9 and 15. It has a price there: it sees only 2 and 3 of 16 cuts, so JimatProof cannot prove a timer yet. Code and definitions: [`src/lib/audit.ts`](src/lib/audit.ts).

**A cut the way a thermostat makes it.** A warmer setting does not lower the watts; it makes the compressor run less. So the 20% cut was also made on the real run times: as short extra pauses inside each use (8 minutes in the median, all under 20) it is seen in 16 of 16 week-against-week comparisons, and when each run ends sooner, so that the pauses between runs grow, in 0 of 16, because the use then only looks shorter. There is a second blind spot: a pause of over 20 minutes starts a new use, and 27 of the 45 pauses of up to 45 minutes on this unit were that long, so power per use can miss part of what a warmer setting does. (An earlier version of this page said the compressor "never paused" in 93 of 110 uses; that count ignored those long pauses.) Code: `pauseTest` in [`src/lib/audit.ts`](src/lib/audit.ts).

**September is not a blind exam.** Those readings were run three times ([`scripts/held-out.ts`](scripts/held-out.ts)): once with the first rules, once after the one-week rule had been committed, and once after a fix that this second run itself showed was needed (see "How it was wrong"). The week-against-week rows are the same in all three. The times are in the experiment log. No change to the appliance is on record for that month, but nobody was watching for one either, and if a housemate moved the thermostat in either period the owner would not know.

**Other people's air conditioners.** The same rules, unchanged, were run on six office units from a public dataset. They held on the one unit that draws a steady power, like the author's (0 false savings in 172 comparisons), and failed on the five whose power swings with the load (58 in 860). JimatProof now gives no verdict when the power around a change is not steady; on those five units it still judges 100 comparisons, and 6 of them are false savings. Details and how to rerun it: [below](#on-air-conditioners-that-are-not-the-authors-a-public-dataset).

![How JimatProof works: GridGuard meter → Google Drive → code and Gemini → verdict](public/architecture.svg)

## Why it matters

Air conditioners are now in 68.8% of Malaysian homes ([DOSM Basic Amenities Survey 2024, reported by EdgeProp](https://www.edgeprop.my/content/1914861/malaysia-logs-78-home-ownership-2024-near-universal-access-electricity-and-water—dosm)); in a UNEP United for Efficiency survey of 15 Malaysian homes they used 41% of household electricity ([U4E, 2024](https://united4efficiency.org/wp-content/uploads/2024/03/AC-Market-Assessment-Report_Final_240518.pdf)). Savings claims are rarely checked: Malaysia's Energy Commission says it has never approved any "energy-saving device", because studies found they do not cut bills as sellers claim ([ST](https://www.st.gov.my/has-any-energy-saving-device-esd-been-approved-energy-commission)), and when researchers at UTeM tested one that was advertised to save 15% to 40%, they put the saving at about 3%, or RM5.27 a month ([IJEEAS, 2022](https://ijeeas.utem.edu.my/ijeeas/article/view/6093)), for a device priced at RM200 to RM300 ([The Star, 11 Nov 2026](https://www.thestar.com.my/news/true-or-not/2026/11/11/quickcheck-can-plug-in-energy-saving-devices-cut-your-electricity-bill)). In the UK, Which? tested eight such plugs in 2025 and found no evidence that they worked ([Which?, 2025](https://www.which.co.uk/policy-and-insight/article/illegal-and-potentially-dangerous-scam-eco-plugs-still-widely-available-to-buy-on-online-marketplaces-which-investigation-warns-a6edD7x0ZG5S)). Serious investments are not safe either: in a randomised trial with about 30,000 US homes, upgrades cost about twice what they saved, and the projected savings were more than three times the actual ones ([Fowlie, Greenstone & Wolfram, 2018](https://doi.org/10.1093/qje/qjy005)). Shared rentals add a split incentive: occupants who don't pay the bill have little reason to save, and only individual metering lets savings be checked on actual rather than predicted numbers ([EU JRC, 2017](https://publications.jrc.ec.europa.eu/repository/bitstream/JRC101251/ldna28058enn.pdf)). That is exactly our living room — and students renting off campus are common enough that Sarawak issued off-campus housing guidelines for its state universities, including mine ([FMT, 2025](https://www.freemalaysiatoday.com/category/nation/2025/06/27/new-guidelines-to-ensure-safe-clean-off-campus-housing-in-sarawak)).

## What it does

1. **Identify** — Gemini names the appliance from its power signature (step size, run lengths, thermostat pauses, time of day) and **checks it against what people say**. When the owner and the meter disagree, the agent lists the evidence and asks; it does not pick a side, and it proposes nothing until the disagreement is settled. A deterministic rule also flags a named inverter model on a load that looks fixed-speed. Every correction stays on the record.
2. **Price** — deterministic code prices it on the real tariff: SEB Tariff D (Sarawak) charges the *whole month* at one band rate; TNB's July 2025 tariff and a flat landlord sub-meter rate are supported too. Here the landlord pays, so the cost is shown as a range on the landlord's SEB bill (the house total is not published), next to what it would cost on the tenants' 35 sen/kWh sub-meter rate. The monthly pace averages each part of the day over the days whose readings cover it.
3. **Propose** — Gemini calls deterministic tools (every use with its outdoor temperature, saving estimates on the real bill) and proposes **one** change, how the meter will check it, and how many days that needs. It can draft a message for the people who use the appliance; it never sends anything. (Since 24 Dec 2026 code refuses the plan on the page, 25 °C instead of 23 °C: this test cannot judge a temperature setting.)
4. **Approve and change** — only people act on the appliance. The agent never switches it.
5. **Verify** — every use after a change is compared with normal uses **at the same outdoor temperature** (hourly weather for Sibu), and a permutation test that shuffles whole days says how often chance alone would look this good. A verdict needs about a week of uses on each side; before that the answer is "too early to tell". "True" needs a median at least 10% lower.
6. **Does the checker cheat?** — the whole method is run where **nothing changed** (it must not claim a saving) and with **cuts put in by code** (it must see them), next to what a plain before/after comparison says about the same readings. None of this is presented as a saving.

### The house (29 days, 24 Nov to 22 Dec 2026)

- About 3.57 kWh a day (107 kWh a month at that pace): 37% in the daytime, 28% in the evening, 36% late at night, at about 879 W while running.
- About RM14.46–27.31 a month on the landlord's SEB bill; RM37.49 on the tenants' 35 sen/kWh sub-meter rate.
- Weeks rebuilt from the real days: a 20% cut in power is caught every time with 14 days (a week before, a week after). A 10% cut cannot be proven within four weeks.
- Readings finer than the hour, and all readings before 19 Dec, stay private; only aggregates in `data/earlier-readings-summary.json` are published, made by `scripts/earlier-readings.ts`. The game uses `data/seller-game.json` (`scripts/seller-game.ts`): 23 percentages sorted by size, each with one rough clue (how the running time changed, in fifths of the longest 3 days), no dates and no hours.
- **No change was made during the hackathon** (the owner chose not to ask his housemates to change the shared air conditioner), **so no saving is claimed.**

## What is real

- **Meter:** GridGuard 001, an ESP32 power meter built by the author as his final-year project, logging about every 10 s to Google Drive. **Only hourly totals are published** ([`data/public/hourly/`](data/public/hourly/), from 19 Dec 2026): the 10-second readings would show when the housemates are home, so they stay private, like the earlier readings from 24 Nov. Every result on the page was computed from the full readings by `scripts/export-public.ts`, and every use time shown is rounded to the hour.
- **Weather:** hourly temperature, humidity and rain for Sibu from [Open-Meteo](https://open-meteo.com), stored in [`data/weather.json`](data/weather.json).
- **Tariffs:** SEB Tariff D rate table (hosted by the Energy Commission) and TNB's official July 2025 schedule, with the 2026 rules (Sarawak 25% discount, SST, AFA, EEI). The formulas are unit-tested against published worked examples (SEB 1,200 kWh = RM386.88 before the discount; TNB 1,200 kWh in April 2026 = RM567.95). Sources are cited in [`src/lib/tariff.ts`](src/lib/tariff.ts).
- **The experiment record** — every agent output, approval, correction and note — is [`data/experiment.json`](data/experiment.json).

## Responsible AI

- **Code does the numbers.** Appliance runs, energy, data coverage, bills, the per-use test and the validation are plain TypeScript with unit tests (`npm test`).
- **Gemini reads, chooses and explains**: naming the appliance, spotting where people and the meter disagree, choosing a change that fits the household, explaining results.
- **Number guard.** Every figure Gemini writes is checked against the numbers code computed (exactly or rounded); if one is missing, the answer is rejected and kept in a guard log, and it never replaces an accepted answer. It caught a real mistake: Gemini priced a saving at "RM 2.52" using the owner's room rate, although the landlord pays for this unit. It checks where a number comes from, not whether it is used well; recommended settings such as 25 °C are choices, not measurements. A small number with a unit needs a source too, since Gemini once wrote "12 days of normal use" that no check had returned (seen by the author; the rule came after). A second check compares a plan with the proof table: a plan may not claim fewer days than the table needs. It caught the same mistake in 7 runs of the plan step (a 10% cut "proven" in 7 or 14 days), so `estimate_saving` now returns the days itself (`proofFor` in `src/lib/earlier.ts`), and when code says a plan can never be proven, the agent gets one chance to change its idea.
- **People stay in the loop — and the meter checks them.** The meter corrected the owner twice ("only at night"; "it's my room's inverter unit"). When the agent took the second claim on trust, that was fixed with a deterministic signature check. All of it is on the record.
- **No invented savings.** Projections are labelled as projections. Only meter data counts as proof, and the verifier is shown failing to claim savings on days when nothing changed.
- **Privacy.** Gemini receives summaries only — never raw readings. The house's address, the landlord and the house's total bill are not published. The housemates know the meter is there. The published build has no readings finer than the hour: the page, `/try`'s sample house, the experiment record and the recorded Gemini answers all round use times to the hour (a use's start is rounded down and its end up, to whole hours). Before the repository was made public, every commit was cleaned to the same standard (the 10-second readings and minute-level use times taken out); the code and the commit dates were kept, so the log still shows what was built when, from the first commit on 21 Dec 2026.
- **Quota-aware.** Gemini's free tier allows 20 requests per model per day, so the agent falls back across models, never lets a failed call overwrite an earlier answer, and the public demo shows recorded runs instead of live ones.

## Verdict display (new hardware)

[`firmware/verdict_display`](firmware/verdict_display) turns an ESP32 or ESP32-C3 and a 128x64 OLED into a desk version of "Real saving, or luck?": it shows a comparison, you press BOOT, it shows what really happened and what JimatProof says. The rounds are built in, so it needs no network. One firmware covers both boards and both common OLED chips (hold BOOT for 3 seconds to switch between SH1106 and SSD1306). It is separate from the GridGuard meter, runs on USB power only, and never touches mains wiring. Wiring and build commands are in its [README](firmware/verdict_display/README.md). It compiles for both boards; it has not been run on a board yet.

## Try it on your own data

`/try` checks claims about any appliance from a CSV with a `timestamp` column and a watts column (GridGuard, Shelly, Tuya and most smart-plug exports), in the browser: "it only runs at night", "it is an inverter", "each use runs longer when it is hotter" (needs weather), and "a change I made cut its use" (pick the time). It also shows how many days of data it would take to prove a 20% cut. It opens on the sample house (the real readings), and `/try?claim=...` opens it with a claim already asked. Two public air conditioners or your own file can be loaded instead.

**Ask Gemini** (`/api/try`): type any claim. Gemini turns it into one of six fixed checks (`check_time_share`, `check_night_only`, `check_inverter`, `check_hotter`, `check_change`, `days_to_prove`) and fills in the hours, time or cut size; code runs the check and decides the verdict; Gemini explains it. Its words must pass the number guard, and a code rule checks that the kind of test matches the claim's wording ("nobody / never / off" must be tested as "never"). Only a summary and the list of uses are sent to the server, never the raw readings. The key stays on the server; live runs are capped (`TRY_AI_DAILY_LIMIT`, default 24 a day, and 8 per visitor per hour); past the cap, or when every Gemini model is busy, the sample house falls back to a recorded run and says so, and simple claims (a date and a size, or hours of the day) are read by code. Without a key (the public site had none on 24 Dec 2026) the pages say that the AI is off and work that way, repeated questions are cached, and the sample house has recorded runs in `data/try-ai-recorded.json`. Without a key, or when the cap is reached, the page shows the code-only result and says why.

Small appliances work too: "on" means 50 W above standby, or 30% of the way to the appliance's high readings for small loads (never under 5 W), so a 45 W fan is detected and an air conditioner keeps the 50 W rule.

## How the luck check works, and how it was wrong

Each use after a change is compared with normal uses (adjusted for outdoor temperature when the normal uses show a clear link with it). The luck check is a one-sided rank test: if the change did nothing, how often would relabelling the days as "before" and "after" give a gap at least this large? Every relabelling is tried when there are at most 20,000, otherwise a seeded sample.

It has been wrong five times, all found on 23 Dec 2026:

- **It shuffled single uses.** Uses on one day share the weather and the people at home, so they are not separate evidence. In 999 pretend changes that gave 65 false savings; shuffling whole days gave 31.
- **It answered too early.** An AI reviewer run by the author picked 20 Dec, noon, on the sample house and got a false "True". Every second hour of the 29 days was then tried: 35 false savings in 2,755 looks, every one with less than a week on a side, because cool or quiet days come in groups. Now there is no verdict without a week on each side. (An earlier version of this page also quoted "0 of 61". 45 of those 61 were 1- or 3-day comparisons that JimatProof could never have called a saving, so the number is gone.)
- **It was too strict about size.** With a true 20% cut, a claim of "20%" was called false in 159 of 172 September looks, over a point or so. With nothing changed, power per use still moved by -3% to +4.5%, so a claimed size now has a 5-point margin: 0 of 172. That margin came from the September days, so it has not been tested on unseen ones.

- **It answered the wrong question.** An AI reviewer typed "a timer I set on 5 Dec cut the bill by 40%" and got "False", from a test of power. A timer changes hours, not power. Claims about running time, the bill or a temperature setting are now never called true or false; the page says what the power did instead ([`changeAbout`](src/lib/claims.ts)).

- **It judged machines it does not fit.** On a public dataset it called 58 savings nobody had recorded, all on units whose power swings with the load ([above](#on-air-conditioners-that-are-not-the-authors-a-public-dataset)). It now gives no verdict when the power around a change is not steady.

A drop under 10% is never called a saving. 5% was tried and dropped, because it "found" 5 false savings in 34 pretend daytime changes instead of 0. The price is that a true 10% cut lands on either side of the line about half the time.

## Built before vs during the hackathon

| | |
|---|---|
| **Before** (reused as a data source) | GridGuard ESP32 meter hardware, firmware and its Google Drive logging (the author's final-year project). |
| **During** (new, first commit 21 Dec 2026; the development history is in the commit log and the time-stamped experiment log in `data/experiment.json`) | Everything in this repository: appliance detection, tariff engine, per-use and per-day verification with weather adjustment, placebo and detection tests, the Gemini agent and its tools, the number guard, the dashboard. |

Tools used: Next.js, React, TypeScript, Vitest, Google Gemini API (gemini-3.8-flash, gemini-3-flash-preview, gemini-3.5-flash and gemini-3.5-flash-lite in turn, whichever is free; each answer names its model), Open-Meteo, Google Drive (GridGuard's log), Vercel, the Geist typeface (SIL Open Font License). The scene pictures (the room, the woman, the seller's hand, the plug, the bill, the stamp and the pocket) were made with OpenAI image generation through Codex; we cut them out and animated them ourselves (WebGL and CSS). The lettering is our own, drawn stroke by stroke in code. Hardware (existing): ESP32-WROOM-32, PZEM-004T. The code was written with **Claude Code** (Anthropic) as an AI pair programmer. The demo video uses ffmpeg, a headless Chromium (Playwright's chrome-headless-shell) for screenshots, a Python assembly script and an AI voice-over (macOS text-to-speech).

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

## On air conditioners that are not the author's (a public dataset)

Everything above is one air conditioner. So the same code was run, with no setting changed, on [CU-BEMS](https://doi.org/10.6084/m9.figshare.11726517.v6) (Pipattanasomporn et al., *Scientific Data* 2020, CC BY 4.0): one floor of an office building in Bangkok, July to December 2018, one reading a minute, seven air-conditioning columns of which six ran. The file, the units, the tests and the sample were written into [`scripts/public-dataset.ts`](scripts/public-dataset.ts) and committed before the file was downloaded.

| Unit | Running power, spread between runs | Total: false savings (of 172) | JimatProof: false savings (of 172) | JimatProof, every sixth hour as the change | With the steady-power rule: judged | still false |
|---|---|---|---|---|---|---|
| z1_AC1 | never ran | | | | | |
| z1_AC2 | 110 W, 200% | 48 | 7 | 877 of 3,094 | 0 | 0 |
| z1_AC3 | 90 W, 178% | 63 | 5 | 489 of 3,194 | 0 | 0 |
| z1_AC4 | 34,755 W, 46% | 58 | 23 | 582 of 3,190 | 44 | 3 |
| z2_AC1 | 26,870 W, 9% | 44 | **0** | 0 of 3,077 | 122 | 0 |
| z4_AC1 | 23,770 W, 52% | 44 | 6 | 48 of 3,069 | 56 | 3 |
| z5_AC1 | 9,680 W, 85% | 58 | 17 | 712 of 3,160 | 0 | 0 |

- **With the rules unchanged:** week against week, the total called a saving in 315 of 1,032 comparisons and JimatProof in 58 (it said "too early" in 276). A 20% cut put in by code was seen by the total in 784 and by JimatProof in 507.
- **Where it failed:** all 58 are on the five units whose power differs a lot from run to run. On the one unit with a narrow band, like the author's (14%), there are none, in 172 comparisons and in 3,077 looks with every sixth hour tried as the change.
- **Why:** the test assumes a machine that draws about the same power whenever it runs, so that a lasting drop means something changed. A unit whose power follows the load breaks that.
- **How to read the zeros:** "too early" counts as "not called a saving". On the steady unit JimatProof judged 122 of the 172 comparisons, called 49 too early and 1 not steady.
- **What changed:** no verdict on a comparison when the uses on either side of the change did not draw a steady power (90th minus 10th percentile of the running power, 20% of the median or more). The 20% line is the one the "is it an inverter?" check already used. With it, JimatProof judges 222 of the 1,032 comparisons (122 on the steady unit, 100 on the others), sees the 20% cut in all 222, and still calls 6 false savings, all among the 100.
- **What this does not show:** the rule was made from these units, so their result with it is not a test of it. And nobody recorded changes in that building, so a "false" saving there may be a real change that no one wrote down.
- On the author's own meter the rule refuses nothing, in either period.

Rerun it:

```bash
mkdir -p data/external
curl -L -o data/external/2018Floor7.csv https://ndownloader.figshare.com/files/21350145   # 34.5 MB
npx vite-node scripts/public-dataset.ts data/external/2018Floor7.csv
```

Two six-week excerpts are in [`public/samples`](public/samples) and can be loaded on `/try`: one unit with a steady power, and one that never has it, so it gets no verdict.

## Planned: one real change

Every cut above is simulated. [`docs/switchback-plan.md`](docs/switchback-plan.md) fixes, before any reading, a six-hour test in which the set temperature goes back and forth between 23 °C and 26 °C by remote control, in an order drawn at random. It asks whether the meter can tell the two apart, not how much is saved, and it is outside the one-week rule. Whether to run it is up to the owner. If `data/switchback.json` exists, it has been run, and `/try` shows the result, whatever it is.

## Limitations

- One meter of the author's own, one appliance, 29 days; on public data it holds only for units that draw a steady power (see above), so most inverter air conditioners get no verdict. The checker's detection power grows with more days; the page shows how much it can see today. Pretend changes share days, so they are a sanity check, not a formal error rate.
- The number guard checks provenance, not meaning.
- No change was made in the hackathon window, so the full loop (approve → change → verified saving) has not been completed on real data yet.
- The meter goes offline for some hours at night; days with less than 80% of readings are left out of comparisons and the page says so.
- Costs to the landlord are a range because the house's total use is not published.

## Licence

MIT
