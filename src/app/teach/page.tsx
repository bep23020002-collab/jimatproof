import Link from "next/link";
import { loadEarlier } from "@/lib/earlier";

export const metadata = {
  title: "Real saving, or luck? A 10-minute class activity",
  description: "Five comparisons from a real power meter, a show of hands, and two habits for judging any claim that something 'worked'. Print it; no meter or AI needed.",
};

const span = (d: number) => (d === 1 ? "the day" : d === 7 ? "the week" : `the ${d} days`);

export default function Teach() {
  const rounds = loadEarlier()?.rounds ?? [];
  return (
    <main className="wrap teach">
      <p className="noprint">
        <Link href="/details#rounds">← Play it on screen</Link>
      </p>
      <h1>Real saving, or luck?</h1>
      <p className="lead">A 10-minute class activity about claims that something “worked”. You need this page and raised hands. No meter, no AI, no login.</p>

      <h2>1. Vote (2 minutes)</h2>
      <p>
        These are real readings from one air conditioner in a student house. In some rounds no change is on record, and people just used it less. In others, a computer then cut its power by 20%, to copy a better machine. For each one, vote: did
        the machine change, was it just used less, or is it too early to tell?
      </p>
      <table className="t">
        <thead>
          <tr>
            <th>Round</th>
            <th>What the total says</th>
            <th className="box">It changed</th>
            <th className="box">Just used less</th>
            <th className="box">Too early to tell</th>
          </tr>
        </thead>
        <tbody>
          {rounds.map((r, i) => (
            <tr key={i}>
              <td>{i + 1}</td>
              <td>
                “It used {r.plainPct}% less electricity than {span(r.days)} before.”
              </td>
              <td className="box" />
              <td className="box" />
              <td className="box" />
            </tr>
          ))}
        </tbody>
      </table>

      <h2>2. A clue, and a second vote (4 minutes)</h2>
      <p>
        Now read out the clue for each round: how much power the machine drew <i>while it was running</i>. Vote again. Then give the answers. Who changed their mind, and why?{" "}
        <a className="noprint" href="#answers">
          Show the clues and answers (teacher)
        </a>
      </p>

      <h2>3. Two habits (2 minutes)</h2>
      <ol>
        <li>
          <b>Measure the thing that was changed, not the total.</b> People change <i>how long</i> they run something. A better machine changes <i>how much power it draws</i> while it runs. A bill mixes the two.
        </li>
        <li>
          <b>Wait a week before and a week after.</b> Quiet days often come together. A few of them in a row look just like a saving.
        </li>
      </ol>

      <h2>4. Talk about it (2 minutes)</h2>
      <ul>
        <li>A school fits new lights in December and the bill falls. What else changed in December?</li>
        <li>Your marks went up after you bought a new pen. What would you need to see before you believed in the pen?</li>
        <li>In two of the rounds, the honest answer is “too early to tell”. What does waiting cost? What does not waiting cost?</li>
      </ul>

      <section className="answers" id="answers">
        <h2>Clues and answers (for the teacher)</h2>
        <table className="t">
          <thead>
            <tr>
              <th>Round</th>
              <th>Clue: power while running</th>
              <th>Answer</th>
              <th>Why</th>
            </tr>
          </thead>
          <tbody>
            {rounds.map((r, i) => (
              <tr key={i}>
                <td>{i + 1}</td>
                <td>{r.usePct === null ? "only one day: too little to say" : `${Math.abs(Math.round(r.usePct))}% less`}</td>
                <td>
                  <b>{r.truth === "cut" ? "It changed" : r.days < 7 ? "Too early to tell" : "Just used less"}</b>
                </td>
                <td>
                  {r.truth === "cut"
                    ? r.plainPct < 10
                      ? "People ran it for longer, so the total hid the change."
                      : `People also ran it for less time, so the total made a ${r.cutPct}% cut look like ${r.plainPct}%.`
                    : r.days < 7
                      ? "With less than a week on each side nobody can know. (No change is on record: it was just used less.)"
                      : "No change is on record. Under 10% up or down is normal."}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="muted">
          The rounds were picked because the total is misleading in them. The 20% change is simulated: a computer lowered the power in real readings. Readings: GridGuard meter 001, Sibu, Malaysia, November and December 2026. Free to copy for teaching (MIT licence).
        </p>
      </section>
    </main>
  );
}
