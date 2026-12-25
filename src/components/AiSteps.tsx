import type { ReactNode } from "react";
import type { TryResult } from "@/lib/agent/tryAgent";
import { TEST_WORDS, filledIn, whyReplaced } from "@/lib/agent/words";
import { VERDICT_LABEL } from "@/lib/claims";

const firstSentence = (s: string) => s.match(/^.*?[.!?](?=\s|$)/)?.[0] ?? s;

/** Who did what in one run: the AI's steps and the code's, taken from the record of that run. */
export default function AiSteps({ r, noVerdict = false }: { r: TryResult; /** The visitor's own claim, run on the sample: no verdict on it. */ noVerdict?: boolean }) {
  if (!r.answer || !r.trace?.length) return null;
  const call = [...r.trace].reverse().find((t) => t.name === r.answer!.basedOn);
  if (!call || !TEST_WORDS[call.name]) return null;
  const blanks = filledIn(call.args);
  const result = call.result as { evidence?: string; inWords?: string } | null;
  const why = whyReplaced(r);
  const steps: { who: "AI" | "Code"; did: string; what: ReactNode }[] = [
    {
      who: "AI",
      did: "read the sentence and picked a test",
      what: (
        <>
          <b>{TEST_WORDS[call.name]}</b>
          {blanks.length > 0 && <> It filled in: {blanks.join(", ")}.</>}
        </>
      ),
    },
    {
      who: "Code",
      did: noVerdict ? "ran the test on the sample meter" : "ran the test on the meter and decided",
      what: (
        <>
          {result?.evidence ?? result?.inWords ?? ""} {r.verdict && !noVerdict && <b>{VERDICT_LABEL[r.verdict]}.</b>}
        </>
      ),
    },
    { who: "AI", did: "wrote the explanation, and code checked every number in it", what: <>“{firstSentence(r.answer.explanation)}”</> },
  ];
  if (why)
    steps.push({
      who: "Code",
      did: "threw out the AI's advice",
      what: (
        <>
          <s>“{r.nextStepWas}”</s> {why}
        </>
      ),
    });
  return (
    <ol className="steps4">
      {steps.map((s, i) => (
        <li key={i}>
          <span className={`who ${s.who === "AI" ? "ai" : "code"}`}>{s.who}</span> <span className="did">{s.did}</span>
          <p>{s.what}</p>
        </li>
      ))}
    </ol>
  );
}

/** One recorded run, step by step. */
export function RunCard({ r }: { r: TryResult }) {
  const at = new Date(r.at).toLocaleString("en-GB", { timeZone: "Asia/Kuching", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  return (
    <div className="card">
      <p style={{ margin: 0 }}>
        <b>“{r.question}”</b>
      </p>
      <p className="muted" style={{ margin: "2px 0 0" }}>
        Recorded on {at}, Google Gemini ({r.model}). I made up the claim; the readings and the AI&apos;s words are real.
      </p>
      <AiSteps r={r} />
    </div>
  );
}
