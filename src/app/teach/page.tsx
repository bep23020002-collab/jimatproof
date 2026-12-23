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
        <Link href="/">← Play it on screen</Link>
      </p>
      <h1>Real saving, or luck?</h1>
      <p className="lead">A 10-minute class activity about claims that something “worked”. You need this sheet and a show of hands. No meter, no AI, no login.</p>

      <h2>1. Vote (3 minutes)</h2>
      <p>
        These are real readings from one air conditioner in a student house. In some rounds nothing was changed. In others, a computer lowered its power by 20% afterwards, as a better machine would. For each one, vote: a real change, or just
        luck?
      </p>
      <table className="t">
        <thead>
          <tr>
            <th>Round</th>
            <th>What the total says</th>
            <th>Real change</th>
            <th>Just luck</th>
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
            </tr>
          ))}
        </tbody>
      </table>

      <h2>2. Reveal (3 minutes)</h2>
      <p>Read out the answers from the second page. Which round fooled the most people? What did the total hide?</p>

      <h2>3. Two habits (2 minutes)</h2>
      <ol>
        <li>
          <b>Measure the thing that was changed, not the total.</b> People change <i>how long</i> they run something. A better machine changes <i>how much power it draws</i> while it runs. A bill mixes the two.
        </li>
        <li>
          <b>Wait a week on each side.</b> Quiet days come in groups. A few of them in a row look just like a saving.
        </li>
      </ol>

      <h2>4. Talk about it (2 minutes)</h2>
      <ul>
        <li>A school fits new lights in December and the bill falls. What else changed in December?</li>
        <li>Your marks went up after you bought a new pen. What would you need to see before you believed in the pen?</li>
        <li>In two of the rounds, the honest answer is “too early to tell”. What does waiting cost? What does not waiting cost?</li>
      </ul>

      <section className="answers">
        <h2>Answers (keep this page back)</h2>
        <table className="t">
          <thead>
            <tr>
              <th>Round</th>
              <th>Answer</th>
              <th>Why</th>
            </tr>
          </thead>
          <tbody>
            {rounds.map((r, i) => (
              <tr key={i}>
                <td>{i + 1}</td>
                <td>
                  <b>{r.truth === "cut" ? "A change" : "Luck"}</b>
                </td>
                <td>
                  {r.truth === "cut"
                    ? `The power in each use fell ${Math.abs(Math.round(r.usePct ?? 0))}%. ${r.plainPct < 10 ? "People ran it longer, so the total hid it." : "People also ran it less, so the total made it look twice as big."}`
                    : r.days < 7
                      ? `Nothing was changed. ${r.days === 1 ? "One quiet day after a busy one." : "People just ran it less for a few days."} With under a week on each side, the honest answer is “too early to tell”.`
                      : "Nothing was changed. People ran it less that week; the power in each use hardly moved."}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="muted">
          The rounds were picked because they fool the total most. The 20% change is simulated: a computer lowered the power in real readings. Readings: GridGuard meter 001, Sibu, Malaysia, November and December 2026. Free to copy for teaching (MIT licence).
        </p>
      </section>
    </main>
  );
}
