"use client";

// The front page: five before/after comparisons built from real readings. Is it a real saving, or luck?
// In two of them the saving was put in by code (20% less power in every later use), and the page says so.
// Every number comes from data/earlier-readings-summary.json (scripts/earlier-readings.ts); no dates are shown.

import { useEffect, useRef, useState } from "react";
import type { Audit, EveryTime, PauseTest, HeldOut, Round } from "@/lib/audit";
import type { OtherUnits } from "@/lib/earlier";

type Vote = "real" | "luck" | "early";
/** With under a week on each side nobody can know, so "too early" is right, and so is a guess that happens to be true. */
const isRight = (a: Vote, r: Round) => (r.days < 7 ? a !== "real" : a === (r.truth === "cut" ? "real" : "luck"));
const span = (d: number) => (d === 1 ? "day" : d === 7 ? "week" : `${d} days`);
/** What a plain comparison would say: 10% less or more counts as a saving. */
const plainSays = (r: Round) => r.plainPct >= 10;
const provedIt = (r: Round) => r.verdict === "verified";
/** How often a change this big happens by itself (the luck check), in words. */
const chance = (p: number | null) => (p === null ? "" : p < 0.01 ? "almost never" : `about 1 time in ${Math.round(1 / p)}`);
const drop = (r: Round) => Math.abs(Math.round(r.usePct ?? 0));

function why(r: Round, a: Vote): { title: string; text: string; checker: string } {
  if (r.truth === "cut")
    return {
      title: `${a === "early" ? "A week on each side is enough here. " : ""}It changed: its power was cut by ${r.cutPct}%.`,
      text: r.plainPct < 10 ? "People also ran it for longer, so the total hid the change." : `People also ran it for less time, so the total made a ${r.cutPct}% cut look like ${r.plainPct}%.`,
      checker: `While running it drew ${drop(r)}% less power. That ${chance(r.p)} happens by itself.`,
    };
  if (r.days < 7)
    return {
      title: a === "early" ? "That is the best answer." : a === "luck" ? "It happens to be true, but nobody could know it yet." : "It was just used less.",
      text: `Nothing was changed: ${r.days === 1 ? "it was one quiet day after a busy one" : "people ran it for less time"}. But ${r.days === 1 ? "one day" : `${r.days} days`} cannot show that, so “too early to tell” is the best answer.`,
      checker: "Too early to tell. It needs 7 days before and 7 days after.",
    };
  return {
    title: `${a === "early" ? "A week on each side is enough here. " : ""}It was just used less. Nothing was changed.`,
    text: "People ran it for less time. The air conditioner itself was no better, and next time they may run it more.",
    checker: `No saving found. While running it drew only ${drop(r)}% less power, and that happens by itself ${chance(r.p)}.`,
  };
}

/** The second clue: what the machine drew while it was running, which is what JimatProof looks at. */
const clueFor = (r: Round) =>
  r.usePct === null ? "Clue: there is only one day of data. That is too little to say anything about the machine." : `Clue: while it was running, it drew ${drop(r)}% less power than before. (Under 10% up or down is normal.)`;

export default function SpotTheSaving({ rounds, audit, totalDays }: { rounds: Round[]; audit: Audit; totalDays: number }) {
  const [i, setI] = useState(0);
  const [answers, setAnswers] = useState<(Vote)[]>([]);
  const next = useRef<HTMLButtonElement>(null);
  /** The "next" button appears where the answer button was, so a double click would skip the answer. */
  const shownAt = useRef(0);
  const [clue, setClue] = useState(false);
  const vote = (a: Vote) => {
    shownAt.current = Date.now();
    setAnswers([...answers, a]);
  };
  const done = i >= rounds.length;
  const r = rounds[Math.min(i, rounds.length - 1)];
  const answered = answers.length > i;
  const right = isRight;
  const score = answers.filter((a, k) => right(a, rounds[k])).length;
  useEffect(() => {
    if (answered) next.current?.focus({ preventScroll: true });
  }, [answered]);

  const plainScore = rounds.filter((x) => plainSays(x) === (x.truth === "cut")).length;
  const tooEarly = rounds.filter((x) => x.days < 7).length;
  const checkerScore = rounds.filter((x) => x.days < 7 || provedIt(x) === (x.truth === "cut")).length;

  return (
    <section className="game card" aria-label="Real saving or luck? A five-round game with real meter readings">
      <div className="game-top">
        <b>{done ? "Your score" : `Round ${i + 1} of ${rounds.length}`}</b>
        <span className="dots" aria-label={`Round ${Math.min(i + 1, rounds.length)} of ${rounds.length}`}>
          {rounds.map((x, k) => (
            <i key={k} className={answers[k] ? (right(answers[k], x) ? "ok" : "no") : k === i ? "now" : ""} />
          ))}
        </span>
      </div>

      {!done ? (
        <div className="round">
          <div className="bars" role="img" aria-label={`Electricity used: ${r.plainPct}% less in the ${span(r.days)} after than in the ${span(r.days)} before`}>
            <div>
              <span className="bar before" style={{ height: "100%" }} />
              <small>{r.days === 1 ? "day" : span(r.days)} before</small>
            </div>
            <div>
              <span className={`bar after ${answered ? (r.truth === "cut" ? "real" : "fake") : ""}`} style={{ height: `${Math.max(4, 100 - r.plainPct)}%` }} />
              <small>{r.days === 1 ? "day" : span(r.days)} after</small>
            </div>
          </div>
          <div className="ask-side" aria-live="polite">
            <p className="claim">
              “It used <b>{r.plainPct}% less</b> electricity than the {span(r.days)} before.”
            </p>
            {!answered ? (
              <>
                <p className="muted">
                  {i === 0 ? "Five tricky ones, picked because the total is misleading. In some, a computer then cut the power by 20%, to copy a better machine. " : ""}What happened to the air conditioner?
                </p>
                {clue && <p className="clue">{clueFor(r)}</p>}
                <div className="btns">
                  <button className="btn big" onClick={() => vote("real")}>
                    It changed
                  </button>
                  <button className="btn big" onClick={() => vote("luck")}>
                    Just used less
                  </button>
                  <button className="btn big" onClick={() => vote("early")}>
                    Too early to tell
                  </button>
                  {!clue && (
                    <button className="btn link" onClick={() => setClue(true)}>
                      Give me a clue
                    </button>
                  )}
                </div>
              </>
            ) : (
              <>
                <p className={`reveal ${right(answers[i], r) ? "ok-t" : "bad-t"}`}>
                  {!right(answers[i], r) ? "✗ Wrong. " : r.days < 7 && answers[i] === "luck" ? "✓ A lucky guess. " : "✓ Right. "}
                  <span>{why(r, answers[i]).title}</span>
                </p>
                <p>{why(r, answers[i]).text}</p>
                <p className="says">
                  <b>The total says:</b> {plainSays(r) ? `“You saved ${r.plainPct}%!”` : "“Hardly any saving.”"} {plainSays(r) !== (r.truth === "cut") ? "✗" : r.plainPct > 1.5 * (r.cutPct ?? 100) ? "✓ a change, but half that size" : "✓"}
                  <br />
                  <b>JimatProof:</b> {why(r, answers[i]).checker} {r.days < 7 || provedIt(r) === (r.truth === "cut") ? "✓" : "✗"}
                </p>
                <button ref={next} className="btn primary big" onClick={() => Date.now() - shownAt.current > 450 && (setClue(false), setI(i + 1))}>
                  {i + 1 < rounds.length ? "Next one →" : "See the score →"}
                </button>
              </>
            )}
          </div>
        </div>
      ) : (
        <div className="final" aria-live="polite">
          <div className="scores">
            <div>
              <b>{score}/{rounds.length}</b>
              <span>You</span>
            </div>
            <div>
              <b>{plainScore}/{rounds.length}</b>
              <span>The total</span>
            </div>
            <div className="best">
              <b>{checkerScore}/{rounds.length}</b>
              <span>JimatProof{tooEarly ? ` (${tooEarly} of them “too early”)` : ""}</span>
            </div>
          </div>
          <p>
            These five are hard on purpose. But over {totalDays} days in which I changed nothing, week against week, the total still showed a saving that was not there in {weekOf(audit).plainFalse} of {weekOf(audit).comparisons} comparisons.
          </p>
          <div className="btns">
            <a className="btn primary big" href="/try">
              Check something you were told →
            </a>
            <button
              className="btn big"
              onClick={() => {
                setAnswers([]);
                setClue(false);
                setI(0);
              }}
            >
              Play again
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

/** Two of Gemini's own sentences that code did not let through. Quoted from the guard log, never retyped. */
export function GuardCard({ log }: { log: { draft: unknown }[] }) {
  const quote = (find: RegExp) => {
    for (const g of log)
      for (const text of Object.values((g.draft ?? {}) as Record<string, unknown>)) {
        const hit = typeof text === "string" ? text.match(find) : null;
        if (hit) return hit[0];
      }
    return null;
  };
  const items = [
    { q: quote(/Reducing the average power[^]*?RM 2\.52 per month/), why: "Rejected by code: no calculation had given RM 2.52. Gemini used the price of my room, but the landlord pays for this unit." },
    { q: quote(/Check the GridGuard meter after 14 days of using the 24 °C setting/), why: "Rejected by code: it promised proof of a 10% cut in 14 days. In weeks rebuilt from this meter, 14 days caught that cut about half the time, and 80% is needed." },
  ].filter((x): x is { q: string; why: string } => x.q !== null);
  if (items.length === 0) return null;
  return (
    <section className="block">
      <h2>Code checks the AI: two sentences it rejected</h2>
      <div className="methods guard">
        {items.map((x) => (
          <div key={x.q} className="card">
            <p className="struck">
              <s>“{x.q}”</s>
            </p>
            <p style={{ margin: 0 }}>{x.why}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

/** Units from a public dataset: where the rules held, where they did not, and the rule that came out of it. */
function OthersCard({ o }: { o: OtherUnits }) {
  const ran = o.units.filter((u) => u.uses > 0);
  const steady = ran.filter((u) => (u.runSpreadPct ?? 100) < 20);
  const sum = (us: typeof ran, f: (u: (typeof ran)[number]) => number) => us.reduce((n, u) => n + f(u), 0);
  const t = o.total;
  const swing = ran.filter((u) => !steady.includes(u));
  const judgedOf = (us: typeof ran) => sum(us, (u) => u.weekAgainstWeek.comparisons - u.weekAgainstWeek.tooEarly - u.weekAgainstWeek.notSteady);
  const left = sum(swing, (u) => u.weekAgainstWeek.jimatproofFalseSteady);
  return (
    <div className="card exam">
      <b>And on air conditioners that are not mine? {ran.length} office units in Bangkok, from a public dataset</b>
      <p>
        With my rules unchanged, week against week over six months: the total “saved” in <b>{t.totalFalse} of {t.comparisons.toLocaleString("en")}</b>, JimatProof in{" "}
        <b className="bad-t">{t.jimatproofFalse}</b> (it judged {t.comparisons - t.tooEarly} and called the rest too early). All {t.jimatproofFalse} came from the {ran.length - steady.length} units whose power swings with the load. On the {steady.length === 1 ? "one unit" : `${steady.length} units`} that
        {steady.length === 1 ? " draws" : " draw"} a steady power: <b className="ok-t">{sum(steady, (u) => u.weekAgainstWeek.jimatproofFalse)} of {sum(steady, (u) => u.weekAgainstWeek.comparisons)}</b>.
      </p>
      <p style={{ marginBottom: 0 }}>
        So JimatProof now gives no verdict when the power around a change is not steady. On those {ran.length - steady.length} units it then still judges {judgedOf(swing)} comparisons, and {left} of them{" "}
        {left === 1 ? "is" : "are"} still {left === 1 ? "a false saving" : "false savings"}. (“Too early” counts as “not called a saving”: on the steady {steady.length === 1 ? "unit" : "units"} it judged {judgedOf(steady)} of the {sum(steady, (u) => u.weekAgainstWeek.comparisons)}.){" "}
        <span className="muted">
          The rule was made from these same units, so this is not a test of it. Nobody recorded changes in that building, so a “false” saving there may be a real change. Data: CU-BEMS
          (Pipattanasomporn et al., 2020), CC BY 4.0.
        </span>
      </p>
    </div>
  );
}

const weekOf = (a: Audit) => a.totals.rows.find((r) => r.days === 7)!;
const monthOf = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

const METRIC_ROWS = [
  { id: "avgW", name: "Power in each use" },
  { id: "minutes", name: "Running time" },
  { id: "kwh", name: "Energy per use" },
] as const;

function Bar({ name, n, of, cls }: { name: string; n: number; of: number; cls: string }) {
  return (
    <div className="mrow">
      <span>{name}</span>
      <span className="track">
        <i className={cls} style={{ width: `${n === 0 ? 0 : Math.max(2, (n / of) * 100)}%` }} />
      </span>
      <b>
        {n}/{of}
      </b>
    </div>
  );
}

/** The headline result as bars, then what it does and does not show. */
export function MethodBars({ audit, everyTime, pauses, totalDays, heldOut, others }: { audit: Audit; everyTime: EveryTime; pauses: PauseTest; totalDays: number; heldOut?: HeldOut | null; others?: OtherUnits | null }) {
  const week = weekOf(audit);
  const short = audit.totals.rows.filter((r) => r.days < 7);
  const add = (k: "comparisons" | "plainFalse") => short.reduce((n, r) => n + r[k], 0);
  const exam = heldOut ? weekOf(heldOut.audit) : null;
  return (
    <>
      <div className="methods">
        <div className="card">
          <b>Nothing changed. Who “finds” a saving?</b>
          <Bar name="Total electricity" n={week.plainFalse} of={week.comparisons} cls="bad" />
          <Bar name="JimatProof" n={week.checkerFalse} of={week.comparisons} cls="good" />
          <p className="muted">
            {totalDays} days of real readings. Each week is compared with the week before, so the {week.comparisons} overlap (about two separate pairs of weeks). “A saving” means at least 10% less. I changed nothing, but a housemate could have moved the thermostat without telling me. JimatProof has not judged a real saving yet: nobody has changed this machine.
          </p>
        </div>
        <div className="card">
          <b>And it says what it cannot judge</b>
          <ul className="refuse">
            <li>
              <b>Too early.</b> It needs a week before the change and a week after.
            </li>
            <li>
              <b>Hours or the bill.</b> A timer changes how long it runs, not how much power it draws.
            </li>
            <li>
              <b>Power that is not steady</b> before or after the change, as on many inverter units.
            </li>
          </ul>
          <p className="muted">So its “True” or “False” is only ever about the power drawn in each use, on a machine that draws a steady power.</p>
        </div>
      </div>
      <p className="trick">
        <b>Two habits do most of the work, and you can copy them.</b> Look at the power it draws while it runs, not at the total: people change how long they run things, a better machine draws less power. And wait a week before
        and a week after. With both, a plain average does as well as JimatProof on this machine: the habits are the point. <a href="/teach">Teach it in 10 minutes: a class sheet to print →</a>
      </p>
      <details className="math card">
        <summary>Does it hold elsewhere? Simulated cuts, older days, and air conditioners that are not mine</summary>
        <div className="card exam">
          <b>{audit.totals.cutPct}% less power, simulated by our code: who sees it?</b>
          <p>
            In the same weeks the total saw it in <b>{week.plainSeen} of {week.comparisons}</b>, JimatProof in <b className="ok-t">{week.checkerSeen}</b>. Made as short extra pauses instead: {pauses.seenAsPauses} of{" "}
            {pauses.comparisons}; made by ending each run sooner: {pauses.seenAsEarlyStop}. Nobody has cut this unit&apos;s power for real yet. With 1 or 3 days on each side the total “saved” {add("plainFalse")} times in {add("comparisons")}; JimatProof answers “too early”.
          </p>
        </div>
      {heldOut && exam && (
        <div className="card exam">
          <b>Does it hold on other days? {heldOut.days} older days, from {monthOf(heldOut.first)}</b>
          <p>
            Week against week, no change on record: the total “saved” in <b>{exam.plainFalse} of {exam.comparisons}</b>, JimatProof in{" "}
            <b className="ok-t">{exam.checkerFalse}</b>. With the 20% put in: the total saw {exam.plainSeen}, JimatProof {exam.checkerSeen}. Few weeks, so I also tried every second hour as the
            moment of change: {heldOut.everyTime.week.falseSavings} false savings in {heldOut.everyTime.week.tests} looks, and the cut seen in {heldOut.everyTime.week.seen}.{" "}
            <span className="muted">Not a blind exam: I had run these days once before adding the one-week rule.</span>
          </p>
        </div>
      )}
      {others && <OthersCard o={others} />}
      </details>
      <details className="math card">
        <summary>How the one-week rule came about, what the luck check adds, and what it cannot do</summary>
        <p>
          <b>A false “True”.</b> An AI reviewer I ran picked 20 Dec, noon, on the sample house, and JimatProof said “True” though I had changed nothing. So I tried every second hour of the {totalDays} days,
          looked at after 1 to 14 days: {everyTime.noRule.falseSavings} false savings in {everyTime.noRule.tests.toLocaleString("en")} looks, all with less than a week on one side. Cool or quiet
          days come in groups. Now it says “too early” there. With a week on each side: {everyTime.week.falseSavings} false savings in {everyTime.week.tests}, and the {everyTime.cutPct}% cut seen in{" "}
          {everyTime.week.seen}. These looks share most of their days, so they are a sweep, not separate trials.
        </p>
        <table className="t">
          <thead>
            <tr>
              <th>Same measure, a week or more on each side</th>
              <th className="r">Averages: false savings</th>
              <th className="r">JimatProof: false savings</th>
              <th className="r">Averages: 20% cut seen</th>
              <th className="r">JimatProof: 20% cut seen</th>
            </tr>
          </thead>
          <tbody>
            {METRIC_ROWS.map((m) => (
              <tr key={m.id}>
                <td>{m.name}</td>
                <td className="r">
                  {audit.byMetric[m.id].plain}/{audit.byMetric[m.id].tests}
                </td>
                <td className="r">
                  {audit.byMetric[m.id].checker}/{audit.byMetric[m.id].tests}
                </td>
                <td className="r">
                  {audit.seenByMetric[m.id].plain}/{audit.seenByMetric[m.id].comparisons}
                </td>
                <td className="r">
                  {audit.seenByMetric[m.id].checker}/{audit.seenByMetric[m.id].comparisons}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p>
          On power with a full week, plain averages do as well as JimatProof. The luck check matters on running time and energy per use, where it removes most false savings but also misses most
          of the cuts, so JimatProof cannot prove a timer yet.
        </p>
        <p>
          <b>What a thermostat does.</b> A warmer setting does not lower the watts, it makes the compressor run less. So the 20% cut was also made that way. As short extra pauses inside each use (about 8 minutes, all under 20), JimatProof saw it in{" "}
          {pauses.seenAsPauses} of {pauses.comparisons} comparisons. When each run just ended sooner, so that the pauses between runs grew, in {pauses.seenAsEarlyStop}: the use then looks shorter, not weaker. And that is what a warmer setting may well do here: a pause of over 20 minutes
          starts a new use, and {pauses.stays.over20Min} of the {pauses.stays.pauses} pauses of up to 45 minutes on this unit were that long. So power per use can miss part of what a warmer setting does.
        </p>
        <p className="muted">
          One meter, one appliance; weeks that overlap are not independent.
          {heldOut
            ? ` September was first run before the one-week rule (${heldOut.firstRun.total} against ${heldOut.firstRun.jimatproof} of ${heldOut.firstRun.comparisons}, but ${heldOut.firstRun.ofWhichUnderAWeek} of those were too short for JimatProof to ever say yes), and again after it. Even without the rule it gave no false saving there (${heldOut.everyTime.noRule.tests.toLocaleString("en")} looks), so September shows that the result holds on other days, not that the rule is needed. The second run also showed that a true “20%” claim could be called false over a 1-point difference, so claimed sizes now have a 5-point margin.`
            : ""}
        </p>
      </details>
    </>
  );
}
