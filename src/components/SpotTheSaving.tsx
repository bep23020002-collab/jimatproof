"use client";

// The front page: five real before/after comparisons. Is it a real saving, or luck?
// Every number comes from data/earlier-readings-summary.json (scripts/earlier-readings.ts); no dates are shown.

import { useEffect, useRef, useState } from "react";
import type { Audit, HeldOut, Round } from "@/lib/audit";

const span = (d: number) => (d === 1 ? "day" : d === 7 ? "week" : `${d} days`);
/** What a plain comparison would say: 10% less or more counts as a saving. */
const plainSays = (r: Round) => r.plainPct >= 10;
const provedIt = (r: Round) => r.verdict === "verified";
/** How often luck alone would look this good (the luck check), in words. */
const luck = (p: number | null) => (p === null ? "" : p < 0.001 ? "less than once in 1,000 times" : `${Math.round(p * 100)}% of the time`);

function why(r: Round): { title: string; text: string; checker: string } {
  if (r.truth === "cut")
    return {
      title: `Real. Its power was cut by ${r.cutPct}%.`,
      text:
        r.plainPct < 10
          ? `Our code lowered the power of every use in the later ${span(r.days)}. People also ran it longer, so the total hid the saving.`
          : `Our code lowered the power of every use in the later ${span(r.days)}. People also ran it less, so the total made the saving look twice as big.`,
      checker: `Proven: ${Math.abs(Math.round(r.usePct ?? 0))}% less power in each use. Luck alone does that ${luck(r.p)}.`,
    };
  return {
    title: "Luck. Nothing was changed.",
    text: r.days === 1 ? "One quiet day after a busy one looks like a miracle." : "The bill dipped because people ran it less those days. The air conditioner itself was no better, and next time they may run it more.",
    checker:
      r.p === null
        ? "Not enough days: one day against one day proves nothing."
        : `No saving: power in each use moved only ${Math.abs(Math.round(r.usePct ?? 0))}%, and luck alone does that ${luck(r.p)}.`,
  };
}

export default function SpotTheSaving({ rounds, audit, totalDays }: { rounds: Round[]; audit: Audit; totalDays: number }) {
  const [i, setI] = useState(0);
  const [answers, setAnswers] = useState<("real" | "luck")[]>([]);
  const next = useRef<HTMLButtonElement>(null);
  const done = i >= rounds.length;
  const r = rounds[Math.min(i, rounds.length - 1)];
  const answered = answers.length > i;
  const right = (a: "real" | "luck", x: Round) => (a === "real") === (x.truth === "cut");
  const score = answers.filter((a, k) => right(a, rounds[k])).length;
  useEffect(() => {
    if (answered) next.current?.focus({ preventScroll: true });
  }, [answered]);

  const pct = (a: number, b: number) => Math.round((a / b) * 100);
  const plainScore = rounds.filter((x) => plainSays(x) === (x.truth === "cut")).length;
  const checkerScore = rounds.filter((x) => provedIt(x) === (x.truth === "cut")).length;

  return (
    <section className="game card" aria-label="Real saving or luck? A five-round game with real meter readings">
      <div className="game-top">
        <b>Real saving, or luck?</b>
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
                <p className="muted">Real readings from one air conditioner. Did something make it use less power, or is this just luck?</p>
                <div className="btns">
                  <button className="btn big" onClick={() => setAnswers([...answers, "real"])}>
                    Real saving
                  </button>
                  <button className="btn big" onClick={() => setAnswers([...answers, "luck"])}>
                    Just luck
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className={`reveal ${right(answers[i], r) ? "ok-t" : "bad-t"}`}>
                  {right(answers[i], r) ? "✓ You got it. " : "✗ Fooled. "}
                  <span>{why(r).title}</span>
                </p>
                <p>{why(r).text}</p>
                <p className="says">
                  <b>Plain before/after:</b> {plainSays(r) ? `“You saved ${r.plainPct}%!”` : "“Hardly any saving.”"} {plainSays(r) === (r.truth === "cut") ? "✓" : "✗"}
                  <br />
                  <b>JimatProof:</b> {why(r).checker} {provedIt(r) === (r.truth === "cut") ? "✓" : "✗"}
                </p>
                <button ref={next} className="btn primary big" onClick={() => setI(i + 1)}>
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
              <span>Plain before/after</span>
            </div>
            <div className="best">
              <b>{checkerScore}/{rounds.length}</b>
              <span>JimatProof</span>
            </div>
          </div>
          <p>
            These five are the ones that fool the total most, and on the last one JimatProof only says “not enough days”. Over all {audit.totals.all.comparisons} comparisons on {totalDays} days
            when nothing was changed, the total showed a false saving {pct(audit.totals.all.plainFalse, audit.totals.all.comparisons)}% of the time.
          </p>
          <div className="btns">
            <a className="btn primary big" href="/try">
              Check a claim about your own appliance →
            </a>
            <button
              className="btn big"
              onClick={() => {
                setAnswers([]);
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
export function MethodBars({ audit, totalDays, heldOut }: { audit: Audit; totalDays: number; heldOut?: HeldOut | null }) {
  const all = audit.totals.all;
  const week = weekOf(audit);
  const short = audit.totals.rows.filter((r) => r.days < 7).reduce((n, r) => n + r.comparisons, 0);
  return (
    <>
      <div className="methods">
        <div className="card">
          <b>Nothing changed. Who “finds” a saving?</b>
          <Bar name="Total electricity" n={all.plainFalse} of={all.comparisons} cls="bad" />
          <Bar name="JimatProof" n={all.checkerFalse} of={all.comparisons} cls="good" />
          <p className="muted">
            {totalDays} days of real readings, every date tried with 1, 3 and 7 days on each side. A saving means at least 10% less. The owner changed nothing; the housemates used it as
            usual.
          </p>
        </div>
        <div className="card">
          <b>Power really cut by {audit.totals.cutPct}%. Who sees it?</b>
          <Bar name="Total electricity" n={week.plainSeen} of={week.comparisons} cls="mid" />
          <Bar name="JimatProof" n={week.checkerSeen} of={week.comparisons} cls="good" />
          <p className="muted">
            Week against week, with the cut put in by our code. With only 1 or 3 days on each side JimatProof proves nothing (0 of {short}): it needs about a week.
          </p>
        </div>
      </div>
      {heldOut && (
        <div className="card exam">
          <b>Then the exam: {heldOut.days} days the rules had never seen</b>
          <p>
            The rules above were tuned on the first record, so I locked them and ran them once on older readings from the same meter ({monthOf(heldOut.first)}). With no change on record, the
            total “saved” 10% or more in <b>{heldOut.audit.totals.all.plainFalse} of {heldOut.audit.totals.all.comparisons}</b> comparisons, JimatProof in{" "}
            <b className="ok-t">{heldOut.audit.totals.all.checkerFalse}</b>. Real 20% cuts, week against week: the total saw {weekOf(heldOut.audit).plainSeen} of {weekOf(heldOut.audit).comparisons},
            JimatProof {weekOf(heldOut.audit).checkerSeen} of {weekOf(heldOut.audit).comparisons}.
          </p>
        </div>
      )}
      <p className="trick">
        <b>The trick is mostly where you look.</b> People change how long they run things. A better machine changes how much power it draws. So JimatProof compares the power in each use, at
        the same outdoor temperature, and then asks how often luck would look this good.
      </p>
      <details className="math card">
        <summary>What the luck check adds, and what it still cannot do</summary>
        <table className="t">
          <thead>
            <tr>
              <th>Same measure on both sides</th>
              <th className="r">Averages: false savings</th>
              <th className="r">JimatProof: false savings</th>
              <th className="r">Averages: real 20% cut seen</th>
              <th className="r">JimatProof: real 20% cut seen</th>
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
          On power, plain averages are already good. On running time and energy per use the luck check removes most false savings, but it also misses most real cuts, so JimatProof cannot
          prove a timer yet. {audit.skipped} more combinations had fewer than 3 uses on a side and were left out for both.
        </p>
        <p className="muted">
          Tests that share days are not independent, and the rules were tuned on this record, so read these as what happened on one meter.{heldOut ? ` On the ${heldOut.days} unseen days JimatProof made ${heldOut.audit.total.checker} false savings in ${heldOut.audit.total.tests} of these tests, plain averages ${heldOut.audit.total.plain}.` : ""}
        </p>
      </details>
    </>
  );
}
