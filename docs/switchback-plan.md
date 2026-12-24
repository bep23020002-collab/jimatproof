# Switchback test: can the meter see one real change?

**Status: planned, not run.** Whether to run it is up to the owner. Written and committed before any reading was taken. If it is run, the result is published either way.

## The question
Every cut JimatProof has seen so far was put into the readings by code. This test makes one real change with the air conditioner's own remote control: the set temperature goes back and forth between 23 °C and 26 °C. Can the meter tell the two apart, by more than luck?

It is **not** a test of a saving, and it sits **outside the one-week rule**. It says something about one air conditioner on these hours only.

## The timetable
- First 60 minutes at 23 °C, not counted, so that the room is already cool.
- Then 10 blocks of 30 minutes: **23, 23, 26, 26, 23, 23, 26, 23, 26, 26**. Six hours in all.
- The order was drawn once from a fixed seed (`PLAN` in [`src/lib/switchback.ts`](../src/lib/switchback.ts)): as many blocks at 23 as at 26, never more than two in a row. That leaves 84 possible orders.
- Same mode and fan speed throughout. The unit is not switched off. Only the remote is touched, never a wire.

## What is measured
The average power of unit 001 over the last 20 minutes of each block, pauses included, whatever their length. The first 10 minutes of a block are left out, because the room is still warming up or cooling down to the new setting.

This is a different measure from "power per use" on the rest of the site, which starts a new use after a pause of 20 minutes. On this unit 27 of the 45 pauses of up to 45 minutes were longer than that, so power per use can miss part of what a warmer setting does.

## What counts as what
- **Seen:** power at 26 °C is at least 10% lower than at 23 °C, **and** fewer than 5% of the 84 possible orders would show a difference at least that large.
- **Not seen:** anything else. That is a result too: either the setting makes little difference on this unit, or six hours are too short to show it.
- **Not enough data:** fewer than 4 good blocks at either setting. A block is good when readings cover at least 80% of its 20 minutes. A block is dropped if the setting was changed more than 5 minutes late, or if somebody else changed it; dropped blocks are listed with the reason.
- One run. No extra blocks, no second try if the answer is not the one hoped for, no change of these rules once the first block has begun. `scripts/switchback.ts` refuses to run if this file or the analysis code is newer than the first block.

## Why this length
From the stays of two hours or more with at least three runs in this meter's own 29 days (pauses of up to 45 minutes counted as one stay): the first run after switching on lasts 21 to 132 minutes (10th to 90th percentile), later runs 15 to 79 minutes (median 24), pauses 11 to 39 (median 23). So one full cycle is roughly 40 to 60 minutes.

A simple room model drawn wide around those figures ([`scripts/switchback-plan.ts`](../scripts/switchback-plan.ts)) compared designs. It is a planning aid, not a prediction.

| Settings | Blocks | Hours | Difference seen | "Seen" when the setting does nothing | Drop shown | Drop if left at each setting for days |
|---|---|---|---|---|---|---|
| 23 / 26 | 6 of 60 min | 7 | 0% | 0% | 78% | 42% |
| 23 / 26 | 8 of 30 min | 5 | 65% | 2.2% | 80% | 41% |
| **23 / 26** | **10 of 30 min** | **6** | **85%** | **3.1%** | **83%** | **40%** |
| 23 / 26 | 8 of 60 min | 9 | 83% | 1.9% | 78% | 42% |
| 23 / 25 | 10 of 30 min | 6 | 65% | 2.5% | 65% | 27% |

- With 6 blocks the luck check can never pass, so 8 is the least that makes sense; 10 short ones do better than 8 long ones.
- **The size will be exaggerated.** After a switch to 26 °C the compressor stays off while the room lives on stored cold, and the next 23 °C block pays for it. In the model a short test shows about twice the lasting difference. So the size is reported for these hours and is never called a saving.

## What is published
The order of the blocks, the setting and average watts of each, the verdict, and any dropped block with the reason. No clock times and no date beyond the month. It does show that somebody was at home for six hours of that month and which temperatures were set, about as much as the hourly totals already on the site. The housemates know that the meter is there; nothing more than that is claimed.
