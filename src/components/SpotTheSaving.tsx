"use client";

// The front page: five real before/after comparisons. Is it a real saving, or luck?
// Every number comes from data/earlier-readings-summary.json (scripts/earlier-readings.ts); no dates are shown.

import { useEffect, useRef, useState } from "react";
import type { Audit, Round } from "@/lib/audit";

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
    text: r.days === 1 ? "One quiet day after a busy one looks like a miracle." : "People just ran it less on those days. The air conditioner itself was no better.",
    checker:
      r.p === null
        ? "Refused to judge: one day against one day proves nothing."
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
            These five fool a plain comparison the most. Over all {audit.total.tests} tests on {totalDays} days when nothing was changed, the plain comparison found a false saving{" "}
            {pct(audit.total.plain, audit.total.tests)}% of the time and JimatProof {pct(audit.total.checker, audit.total.tests)}%.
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

/** The headline result as two bars, with the honest small print. */
export function MethodBars({ audit, totalDays }: { audit: Audit; totalDays: number }) {
  const t = audit.total;
  const week = audit.daily.find((d) => d.days === 7);
  const rows = [
    { name: "Plain before/after comparison", n: t.plain, cls: "bad" },
    { name: "JimatProof", n: t.checker, cls: "good" },
  ];
  return (
    <div className="methods">
      <div className="card">
        <b>False savings found when nothing was changed</b>
        {rows.map((x) => (
          <div key={x.name} className="mrow">
            <span>{x.name}</span>
            <span className="track">
              <i className={x.cls} style={{ width: `${Math.max(1, (x.n / t.tests) * 100)}%` }} />
            </span>
            <b>{Math.round((x.n / t.tests) * 100)}%</b>
          </div>
        ))}
        <p className="muted">
          {t.plain} against {t.checker} of {t.tests} before/after tests on {totalDays} days of real readings.
          {week ? ` Week against week on the daily total: ${week.plain} of ${week.comparisons} false savings, up to ${week.biggestPct}%.` : ""} JimatProof was fooled{" "}
          {audit.byMetric.avgW.checker} time on power, {audit.byMetric.minutes.checker} on running time and {audit.byMetric.kwh.checker} on energy per use. The owner made no change; the
          housemates used it as usual.
        </p>
      </div>
      <div className="card">
        <b>Real {audit.realCut.cutPct}% cuts caught</b>
        {[
          { name: "Plain before/after comparison", n: audit.realCut.plain, cls: "mid" },
          { name: "JimatProof", n: audit.realCut.checker, cls: "good" },
        ].map((x) => (
          <div key={x.name} className="mrow">
            <span>{x.name}</span>
            <span className="track">
              <i className={x.cls} style={{ width: `${(x.n / audit.realCut.comparisons) * 100}%` }} />
            </span>
            <b>
              {x.n}/{audit.realCut.comparisons}
            </b>
          </div>
        ))}
        <p className="muted">
          Code lowered the power of every use in the later week by {audit.realCut.cutPct}%. JimatProof looks at the power in each use, so people using it more or less cannot hide or
          fake a saving.
        </p>
      </div>
    </div>
  );
}
