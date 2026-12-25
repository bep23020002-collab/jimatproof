"use client";

import { useEffect, useRef, useState } from "react";
import type { TryResult } from "@/lib/agent/tryAgent";
import { type ClaimInput, VERDICT_LABEL, type Verdict } from "@/lib/claims";
import AiSteps, { OneRun } from "./AiSteps";

const VERDICT_CLASS: Record<Verdict, string> = { true: "ok-t", likely: "ok-t", false: "bad-t", unlikely: "bad-t", not_proven: "muted", too_early: "muted" };

export const EXAMPLES = [
  "The seller says the plug-in saver I fitted on 14 Dec cuts my electricity by 30%.",
  "It's mostly used in the evening.",
  "Nobody runs it during office hours, 9 to 5.",
  "My landlord says a timer I set on 5 Dec at 6 pm cut the bill by 40%.",
  "How many days would I need to prove a 20% cut?",
];

const fmt = (iso?: string) => (iso ? new Date(iso).toLocaleString("en-GB", { timeZone: "Asia/Kuching", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "");

function SourceLine({ r }: { r: TryResult & { cached?: boolean } }) {
  if (r.source === "gemini")
    return (
      <span className="pill-v ok-t">
        Gemini, live ({r.model}){r.cached ? " · same question answered earlier today" : ""}
      </span>
    );
  if (r.source === "recorded")
    return (
      <span className="pill-v muted">
        Recorded Gemini run, {fmt(r.recordedAt)} ({r.model})
      </span>
    );
  return <span className="pill-v muted">Answered by code, without the AI</span>;
}

export default function AskAI({ input, sample, aiOn, run, first }: { input: ClaimInput; sample: boolean; aiOn: boolean; run: TryResult | null; first?: string | null }) {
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

  return (
    <section className="block">
      <div className="card">
        <form
          className="ask"
          onSubmit={(e) => {
            e.preventDefault();
            ask(q);
          }}
        >
          <textarea rows={2} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && !e.shiftKey && (e.preventDefault(), e.currentTarget.form?.requestSubmit())} maxLength={300} placeholder="I cleaned the filter on 10 Dec and now it uses 15% less power." aria-label="A claim about this appliance" />
          <button className="btn primary" disabled={busy || !q.trim()}>
            {busy ? "Checking…" : "Check it"}
          </button>
          <button type="button" className="btn" disabled={busy} onClick={() => ask(null)}>
            Just read this meter
          </button>
        </form>
        <div className="chips">
          {EXAMPLES.filter((x) => sample || !/\d Dec/.test(x)).map((x) => (
            <button key={x} type="button" className="chip" disabled={busy} onClick={() => (setQ(x), ask(x))}>
              {x}
            </button>
          ))}
        </div>
        {aiOn ? (
          <p className="muted" style={{ marginBottom: 0 }}>
            An AI (Google Gemini) picks the test and explains the answer. Code runs the test and decides. The examples show recorded answers first, because the free AI quota is small.
          </p>
        ) : (
          <div className="muted" style={{ marginTop: 10 }}>
            <b>The AI (Google Gemini) is switched off on this public copy.</b> The examples show its recorded answers. Your own sentence is read by simple rules, which understand:
            <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
              <li>a change, with a date and a size: “I cleaned the filter on 10 Dec and now it uses 15% less power.”</li>
              <li>when it runs: “Nobody uses it after midnight.” “It mostly runs in the evening.”</li>
            </ul>
          </div>
        )}
        {q.length >= 300 && <p className="muted">Only the first 300 characters are read.</p>}
        {error && <p className="err">{error}</p>}
        {busy && <p className="muted" aria-live="polite">{aiOn ? "Picking a test and running it. This can take up to 30 seconds." : "Checking…"}</p>}
      </div>

      {!r && !busy && !first && run && <OneRun r={run} />}

      {r && (
        <div className="card ai-answer" ref={answer}>
          {r.question && <p className="asked">“{r.question}”</p>}
          {sample && /^(The seller|My landlord) says/.test(r.question ?? "") && EXAMPLES.includes(r.question!) && <p className="whose">(An example I made up: no such device or timer was fitted, and the AI was not told. The readings are real.)</p>}
          {r.verdict && sample && <p className="whose">On the sample air conditioner in Sibu, not yours:</p>}
          {r.pickedByCode && r.check && <p className="whose">Read as: “{r.check.claim}”</p>}
          {r.verdict && <p className={`bigverdict ${VERDICT_CLASS[r.verdict]}`}>{VERDICT_LABEL[r.verdict]}</p>}
          {r.answer ? (
            <>
              {r.answer.appliance && (
                <p style={{ margin: "10px 0 4px" }}>
                  <b>Probably:</b> {r.answer.appliance}
                </p>
              )}
              <p className="explain">{r.answer.explanation}</p>
              {r.info && <p>{r.info}</p>}
              {!r.verdict && r.answer.basedOn === "none" && <p className="muted">A meter can&apos;t test this.</p>}
              <p className="muted" style={{ margin: "4px 0" }}>
                Next: {r.answer.nextStep}
                {r.nextStepWas && <span className="muted"> (This tip is written by code, not by Gemini.)</span>}
              </p>
            </>
          ) : (
            <p style={{ margin: "8px 0" }}>
              {r.pickedByCode
                ? `The AI is not available, so simple rules read your sentence. If “Read as” is not what you meant, ignore this answer. ${r.check?.evidence ?? ""}`
                : r.check
                ? "Gemini picked the test, but its explanation said more than the test shows, so it is not used. The result below comes from code."
                : r.question
                  ? (r.info ?? "The AI is not available, and the simple rules could not read this sentence, so there is no answer. Try English, with a date and a size (“since 10 Dec it uses 15% less power”), or a sentence about when it runs (“Nobody uses it after midnight”).")
                  : "The fixed checks on this page need no AI and still work."}
            </p>
          )}
          {r.needsDate && r.question && (
            <div className="btns">
              {sample ? (
                <>
                  {["1 Dec", "7 Dec", "14 Dec"].map((d) => (
                    <button key={d} type="button" className="btn" disabled={busy} onClick={() => { const next = `${r.question} (changed on ${d})`; setQ(next); ask(next); }}>
                      On {d}
                    </button>
                  ))}
                  <span className="muted" style={{ alignSelf: "center" }}>The sample has readings from 24 Nov to 22 Dec 2026.</span>
                </>
              ) : (
                <span className="muted">Add the date to your sentence, for example “on 10 July”.</span>
              )}
            </div>
          )}
          <AiSteps r={r} />
          {r.check && r.pickedByCode && <p className="muted">Rule: {r.check.rule}</p>}
          {r.check && !r.pickedByCode && !r.answer && (
            <div className="codecheck">
              <b>The test code ran:</b> {r.check.claim}
              <p style={{ margin: "4px 0" }}>{r.check.evidence}</p>
              <p className="muted" style={{ margin: 0 }}>Rule: {r.check.rule}</p>
            </div>
          )}
          <div className="srcline">
            <SourceLine r={r} />
            {r.reason && <span className="muted">{r.reason}</span>}
            {r.source === "recorded" && r.canLive !== false && (
              <button type="button" className="btn" disabled={busy} onClick={() => ask(r.question, true)}>
                {busy ? "Asking…" : "Run it live"}
              </button>
            )}
          </div>
          {r.trace && r.trace.length > 0 && (
            <details>
              <summary>The rule, and the raw record of the AI&apos;s calls ({r.trace.length})</summary>
              {r.check && <p className="muted">Rule: {r.check.rule}</p>}
              <pre className="mono">{r.trace.map((t) => `${t.name}(${JSON.stringify(t.args)})\n→ ${JSON.stringify(t.result)}`).join("\n\n")}</pre>
            </details>
          )}
          {r.rejected !== undefined && (
            <details>
              <summary>Gemini&apos;s draft that was not used</summary>
              <pre className="mono">{JSON.stringify(r.rejected, null, 2)}</pre>
            </details>
          )}
        </div>
      )}
    </section>
  );
}
