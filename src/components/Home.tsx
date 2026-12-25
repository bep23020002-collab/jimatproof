"use client";

// The front page: play, two numbers, check a claim, who does what, one limit. Kept short on purpose; tests/words.test.ts
// fails if it grows. Everything behind it is on /details.

import type { TryResult } from "@/lib/agent/tryAgent";
import type { Round } from "@/lib/audit";
import { RunCard } from "./AiSteps";
import { EXAMPLES, onEnter } from "./AskAI";
import SpotTheSaving from "./SpotTheSaving";

export interface HomeProps {
  rounds: Round[];
  days: number;
  week: { comparisons: number; total: number; jimatproof: number };
  run: TryResult | null;
  aiOn: boolean;
}

export default function Home({ rounds, days, week, run, aiOn }: HomeProps) {
  return (
    <>
      <header className="top">
        <div className="wrap simple">
          <div className="brand">
            <b>JimatProof</b>
          </div>
          <a href="/try">Check what you were told</a>
        </div>
      </header>
      <main className="wrap simple">
        <h1>
          “It used {rounds[0]?.plainPct}% less electricity.” <em>Real saving, or luck?</em>
        </h1>
        <p className="lead">Told that something saves power? JimatProof checks it against real meter readings from one air conditioner.</p>

        <SpotTheSaving rounds={rounds} />

        <section>
          <h2>Nobody changed the machine for {days} days. False savings found:</h2>
          <div className="two">
            <div>
              <b className="bad-t">
                {week.total} of {week.comparisons}
              </b>
              by the total
            </div>
            <div>
              <b className="ok-t">
                {week.jimatproof} of {week.comparisons}
              </b>
              by JimatProof
            </div>
          </div>
          <p className="muted">In {week.comparisons} overlapping week-to-week comparisons.</p>
        </section>

        <section id="claim">
          <h2>Were you told something works?</h2>
          <form className="ask" action="/try" method="get">
            <textarea rows={2} name="claim" required maxLength={300} onKeyDown={onEnter} placeholder="This plug saves 30%" aria-label="A claim about saving electricity" />
            <button className="btn primary big">Check it</button>
          </form>
          <div className="chips">
            {EXAMPLES.map((x) => (
              <a key={x.label} className="chip" href={`/try?claim=${encodeURIComponent(x.q)}`}>
                {x.label}
              </a>
            ))}
          </div>
        </section>

        <section id="run">
          <h2>Who does what</h2>
          <ol className="flow">
            <li>
              <span className="who ai">AI</span> reads your sentence and picks a test.
            </li>
            <li>
              <span className="who code">Code</span> runs it on the meter and decides.
            </li>
            <li>
              <span className="who ai">AI</span> explains. Code throws out promises nobody measured.
            </li>
          </ol>
          {!aiOn && <p className="muted">Live AI is off here. Examples show its recorded answers.</p>}
          {run && (
            <details className="fold">
              <summary>See one real run</summary>
              <RunCard r={run} />
            </details>
          )}
        </section>

        <p className="limit">
          <b>The limit:</b> it has not judged a real saving yet. Nobody has changed this air conditioner.
        </p>
        <p className="links">
          <a href="/details">Details and evidence</a> <a href="/teach">For teachers</a>
        </p>
      </main>
      <footer>
        <div className="wrap simple">
          A student project. <a href="https://github.com/bep23020002-collab/jimatproof">Code on GitHub</a>
        </div>
      </footer>
    </>
  );
}
