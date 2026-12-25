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

export default function HowItWorks({ days, week, aiOn }: { days: number; week: { comparisons: number; total: number; jimatproof: number }; aiOn: boolean }) {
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
            Its {game.threeDays.length} numbers are real: each compares 3 days of this air conditioner with the 3 days before, with no change on record. The clue on each slip is real too, but rough: how long the air conditioner ran, in fifths of the
            longest 3 days. Where the clue says it ran less, the total always fell; where it says longer, the total always rose. The plug, its “saves 30%”, the customer, her room and the RM200 are made up. The hands are arranged, so you can learn this: the first cannot
            sell, every later one holds a sale. She buys at {BUYS}% less or more, always. The stamp is the answer JimatProof&apos;s own rules give for 3 days against 3 days: too early to tell.
          </p>
          <p style={{ margin: "10px 0 0" }}>
            This is why JimatProof never judges a claim by the total. It compares the power drawn in each use, and counts the outdoor temperature when the readings show a link.
          </p>
        </div>
      </section>
    </>
  );
}
