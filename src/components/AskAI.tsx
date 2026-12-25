"use client";

import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import type { TryResult } from "@/lib/agent/tryAgent";
import { testPicked, whyReplaced } from "@/lib/agent/words";
import { type ClaimInput, VERDICT_LABEL, type Verdict } from "@/lib/claims";
import { EXAMPLES } from "@/lib/examples";
import { CANT_JUDGE, CANT_JUDGE_WHY, notTheirs, oneLine } from "@/lib/short";
import AiSteps from "./AiSteps";
import { Asker } from "./Room";

const VERDICT_CLASS: Record<Verdict, string> = { true: "ok-t", likely: "ok-t", false: "bad-t", unlikely: "bad-t", not_proven: "muted", too_early: "muted" };

/** Her face beside the answer. Only a measured cut is good news to her; a "Not proven" or a missing test leaves her as she was. */
export const moodFor = (r: Pick<TryResult, "verdict" | "check">) =>
  r.verdict === "false" || r.verdict === "unlikely" ? "worry" : (r.verdict === "true" || r.verdict === "likely") && r.check?.id === "change" ? "hope" : "flat";

/** Short labels on the buttons; the full sentence is what is asked, and it is shown with the answer. */
export { EXAMPLES };

/** Enter sends the claim; Shift+Enter makes a new line. */
export function onEnter(e: KeyboardEvent<HTMLTextAreaElement>) {
  if (e.key !== "Enter" || e.shiftKey) return;
  e.preventDefault();
  e.currentTarget.form?.requestSubmit();
}

/** Opens "Use your own meter" further down the page (components/TryIt.tsx). */
function openOwnMeter() {
  const d = document.getElementById("own-meter") as HTMLDetailsElement | null;
  if (!d) return;
  d.open = true;
  d.scrollIntoView({ block: "start" });
}

const fmt = (iso?: string) => (iso ? new Date(iso).toLocaleString("en-GB", { timeZone: "Asia/Kuching", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "");

/** Who answered. Always on screen, next to the answer. */
function sourceText(r: TryResult & { cached?: boolean }): string {
  if (r.source === "gemini") return r.cached ? "AI answer from earlier today" : "Live AI answer";
  if (r.source === "recorded") return `Recorded AI answer, ${fmt(r.recordedAt).split(",")[0]}`;
  return "Read by simple rules, without AI";
}

export default function AskAI({ input, sample, aiOn, first, days }: { input: ClaimInput; sample: boolean; aiOn: boolean; first?: string | null; /** Days of readings a verdict on the sample rests on. */ days?: number }) {
  const [q, setQ] = useState(first ?? "");
  const asked = useRef(false);
  const [busy, setBusy] = useState(false);
  const [r, setR] = useState<(TryResult & { cached?: boolean }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const answer = useRef<HTMLDivElement>(null);
  // The verdict must be on screen when it arrives: on a phone, or after a tap on the front page, it is below the fold.
  useEffect(() => {
    if (r) answer.current?.scrollIntoView({ block: "start" });
  }, [r]);

  useEffect(() => {
    if (!first || asked.current) return;
    asked.current = true;
    ask(first);
    // Only the claim the visitor arrived with, once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [first]);

  async function ask(question: string | null, live = false) {
    setBusy(true);
    setError(null);
    setR(null); // never leave the last verdict on screen under a new question
    try {
      const res = await fetch("/api/try", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ input: { signature: input.signature, pace: input.pace, uses: input.uses, hourly: input.hourly }, question, sample, live }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
      setR(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const example = EXAMPLES.find((x) => x.q === r?.question);
  const examples = EXAMPLES.filter((x) => sample || !/\d Dec/.test(x.q));
  // The grey sentence in an empty box is one of the examples, and the button checks what the box shows.
  const shown = examples[0].q;
  const theirs = !!r && notTheirs(r, sample, !!example?.madeUp);
  const line = !r ? "" : theirs ? CANT_JUDGE_WHY : oneLine(r);
  /** The test the AI chose, in words; nothing when simple rules chose it. */
  const picked = r && !r.pickedByCode ? testPicked(r) : undefined;
  return (
    <>
      <form
        className="ask"
        onSubmit={(e) => {
          e.preventDefault();
          const claim = q.trim() ? q : shown;
          setQ(claim);
          ask(claim);
        }}
      >
        <textarea rows={3} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onEnter} maxLength={300} placeholder={shown} aria-label="A claim about this appliance" />
        <button className="btn primary big" disabled={busy}>
          {busy ? "Checking…" : "Check it"}
        </button>
      </form>
      {q.length >= 300 && <p className="muted">Only the first 300 characters are read.</p>}
      <details className="fold" open>
        <summary>Examples</summary>
        <div className="chips">
          {examples.map((x) => (
            <button key={x.label} type="button" className="chip" disabled={busy} onClick={() => (setQ(x.q), ask(x.q))}>
              {x.label}
            </button>
          ))}
        </div>
        <p className="muted">{aiOn ? "Examples show recorded AI answers." : "Live AI is off here. Examples show its recorded answers."}</p>
      </details>
      {error && <p className="err">{error}</p>}
      {busy && <p className="muted" aria-live="polite">{aiOn ? "This can take up to 30 seconds." : "Checking…"}</p>}

      {r && (
        <div className="card ai-answer" ref={answer}>
          <Asker mood={theirs ? "flat" : moodFor(r)} />
          {r.question && r.question !== q.trim() && <p className="asked">“{r.question}”</p>}
          {r.pickedByCode && r.check && <p className="whose">Read as: “{r.check.claim}”</p>}
          {r.verdict && sample && !theirs && <p className="whose">{example?.madeUp ? `“${example.label}.” Made-up example, on` : "On"} {days ? `${days} days of ` : ""}the sample air conditioner:</p>}
          {r.verdict && <p className={`bigverdict ${theirs ? "muted" : VERDICT_CLASS[r.verdict]}`}>{theirs ? CANT_JUDGE : VERDICT_LABEL[r.verdict]}</p>}
          {!r.verdict && r.info && !r.needsDate && <p className="bigverdict muted">Not tested</p>}
          <p className="explain">{line}</p>
          {theirs && (
            <button type="button" className="btn big" onClick={openOwnMeter}>
              Use your own meter
            </button>
          )}
          {r.needsDate && r.question && (
            <div className="votes">
              {sample ? (
                ["1 Dec", "7 Dec", "14 Dec"].map((d) => (
                  <button key={d} type="button" className="btn big" disabled={busy} onClick={() => { const next = `${r.question} (changed on ${d})`; setQ(next); ask(next); }}>
                    {d}
                  </button>
                ))
              ) : (
                <p className="muted">Add it to your sentence, for example “on 10 July”.</p>
              )}
            </div>
          )}
          {picked && r.verdict && (
            <p className="did2">
              <span className="who ai">AI</span> read it and picked a test: {picked}
              <br />
              <span className="who code">Code</span> ran it {theirs ? `on the sample: ${oneLine(r).replace(/^While/, "while").replace(/^The/, "the")}` : "and decided."}{whyReplaced(r) && " It also threw out the AI’s advice."}
            </p>
          )}
          <p className="muted">{sourceText(r)}</p>
          <details className="fold">
            <summary>{r.check ? "Show the numbers" : "Tell me more"}</summary>
            {r.answer && (
              <>
                {theirs && <p>This is about the sample air conditioner, not yours.</p>}
                {example?.madeUp && r.check && <p>The claim is made up: nothing was fitted or changed. The AI repeats the claim&apos;s words.</p>}
                {r.answer.appliance && (
                  <p>
                    <b>Probably:</b> {r.answer.appliance}
                  </p>
                )}
                <p>{r.answer.explanation}</p>
                {!r.verdict && r.answer.basedOn === "none" && <p>A meter can&apos;t test this.</p>}
                <p>
                  Next: {r.answer.nextStep}
                  {r.nextStepWas && " (This tip is written by code, not by Gemini.)"}
                </p>
                <AiSteps r={r} noVerdict={theirs} />
              </>
            )}
            {r.info && <p>{r.info}</p>}
            {!r.answer && r.check && (
              <>
                {r.pickedByCode ? <p>If “Read as” is not what you meant, ignore this answer.</p> : <p>Gemini picked the test, but its explanation said more than the test shows, so it is not used.</p>}
                <p>
                  <b>The test code ran:</b> {r.check.claim}
                </p>
                <p>{r.check.evidence}</p>
              </>
            )}
            {!r.answer && !r.check && !r.info && (
              <p>Simple rules understand English sentences about a change, with a date and a size (“since 10 Dec it uses 15% less power”), or about when it runs (“Nobody uses it after midnight”).</p>
            )}
            {r.check && <p className="muted">Rule: {r.check.rule}</p>}
            {sample && <p className="muted">The sample has readings from 24 Nov to 22 Dec 2026, from one living-room air conditioner in Sibu, Malaysia.</p>}
            <p className="muted">
              {r.model && r.source !== "code-only" ? `Google Gemini (${r.model}). ` : ""}
              {r.reason}
            </p>
            {r.source === "recorded" && r.canLive !== false && (
              <button type="button" className="btn" disabled={busy} onClick={() => ask(r.question, true)}>
                Run it live
              </button>
            )}
            {r.trace && r.trace.length > 0 && <pre className="mono">{r.trace.map((t) => `${t.name}(${JSON.stringify(t.args)})\n→ ${JSON.stringify(t.result)}`).join("\n\n")}</pre>}
            {r.rejected !== undefined && (
              <>
                <p>Gemini&apos;s draft that was not used:</p>
                <pre className="mono">{JSON.stringify(r.rejected, null, 2)}</pre>
              </>
            )}
          </details>
        </div>
      )}
    </>
  );
}
