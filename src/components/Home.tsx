"use client";

// The front page: play, two numbers, check a claim, who does what, one limit. Kept short on purpose; tests/words.test.ts
// fails if it grows. Everything behind it is on /details.

import type { TryResult } from "@/lib/agent/tryAgent";
import { RunCard } from "./AiSteps";
import { EXAMPLES, onEnter } from "./AskAI";
import SellIt, { type SellerGame } from "./SellIt";

export interface HomeProps {
  game: SellerGame;
  days: number;
  week: { comparisons: number; total: number; jimatproof: number };
  run: TryResult | null;
  aiOn: boolean;
}

/** One mark for each comparison; the filled ones were taken for a saving. */
const Weeks = ({ of, hit }: { of: number; hit: number }) => (
  <span className="weeks" aria-hidden="true">
    {Array.from({ length: of }, (_, k) => (
      <i key={k} className={k < hit ? "hit" : undefined} />
    ))}
  </span>
);

export default function Home({ game, days, week, run, aiOn }: HomeProps) {
  return (
    <div className="home">
      <header className="top">
        <div className="wrap simple">
          <div className="brand">
            <b>JimatProof</b>
          </div>
          <a href="/try">Check what you were told</a>
        </div>
      </header>
      <main className="wrap simple">
        <SellIt game={game}>
          <div className="pitch">
            <h1>
              This plug does nothing. <em>Can you sell it?</em>
            </h1>
            <p className="lead">Pick days until the number looks good. Then JimatProof checks you.</p>
          </div>
          <p className="source">Drawn scene, real meter readings.</p>
        </SellIt>

        <section>
          <h2>Even a full week can be luck</h2>
          <div className="two">
            <div className="fooled">
              <Weeks of={week.comparisons} hit={week.total} />
              <b>
                {week.total} of {week.comparisons}
              </b>
              looked like savings
            </div>
            <div>
              <Weeks of={week.comparisons} hit={week.jimatproof} />
              <b>
                {week.jimatproof} of {week.comparisons}
              </b>
              fooled JimatProof
            </div>
          </div>
          <p className="muted">Week against week, overlapping. No change on record in {days} days.</p>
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
          <b>The limit:</b> it has not judged a real saving yet. No change to this air conditioner is on record.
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
    </div>
  );
}
