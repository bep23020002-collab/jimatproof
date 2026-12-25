// What the front page no longer says, at the top of /details: who does what, the limit, week against week, and how the game is played.

import game from "../../data/seller-game.json";
import { BUYS } from "./Room";

/** One mark for each comparison; the filled ones were taken for a saving. */
const Weeks = ({ of, hit }: { of: number; hit: number }) => (
  <span className="weeks" aria-hidden="true">
    {Array.from({ length: of }, (_, k) => (
      <i key={k} className={k < hit ? "hit" : ""} />
    ))}
  </span>
);

/** The first tries of the game: how many results sell, and how many tries that takes on average over every possible order. */
export function odds(all: number[] = game.threeDays) {
  const rest = all.slice(1);
  const good = rest.filter((p) => p >= BUYS).length;
  let miss = 1;
  const within: number[] = [];
  for (let t = 1; t <= rest.length - good + 1; t++) {
    miss *= Math.max(0, rest.length - good - t + 1) / (rest.length - t + 1);
    within.push(1 - miss);
  }
  return { results: all.length, rest: rest.length, good, mean: (rest.length + 1) / (good + 1), within };
}

export default function HowItWorks({ days, week, aiOn }: { days: number; week: { comparisons: number; total: number; jimatproof: number }; aiOn: boolean }) {
  const o = odds();
  return (
    <>
      <p className="limit">
        <b>The limit:</b> it has not judged a real saving yet. No change to this air conditioner is on record.
      </p>
      <section className="block">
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
        <p>
          <a href="/try">Check what you were told</a>
        </p>
      </section>
      <section className="block">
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
      <section className="block" id="game">
        <h2>The game</h2>
        <div className="card">
          <p style={{ margin: 0 }}>
            Its {o.results} numbers are real: each compares 3 days of this air conditioner with the 3 days before, with no change on record. The plug, its “saves 30%”, the customer, her room and the RM200 are made up. It opens on the worst number, then draws
            the others in random order without repeats. She buys at {BUYS}% less or more, always. {o.good} of the {o.rest} others reach that, so it takes {o.mean.toFixed(1)} tries on average, and 5 or fewer in {Math.round(o.within[4] * 100)}% of games. Nothing is
            steered. The stamp is the answer JimatProof&apos;s own rules give for 3 days against 3 days: too early to tell.
          </p>
        </div>
      </section>
    </>
  );
}
