"use client";

import { useEffect, useRef, useState } from "react";
import type { TryResult } from "@/lib/agent/tryAgent";
import { type ClaimInput, VERDICT_LABEL, type Verdict } from "@/lib/claims";

const VERDICT_CLASS: Record<Verdict, string> = { true: "ok-t", likely: "ok-t", false: "bad-t", unlikely: "bad-t", not_proven: "muted" };

export const EXAMPLES = [
  "The seller says the plug-in energy saver I fitted on 21 Dec at 8 am cut its power by 30%.",
  "It's mostly used in the evening.",
  "Nobody runs it during office hours, 9 to 5.",
  "It's an inverter, so it never fully switches off.",
  "How many days would I need to prove a 10% cut?",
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
  return <span className="pill-v bad-t">No AI words: code only</span>;
}

export default function AskAI({ input, sample, first }: { input: ClaimInput; sample: boolean; first?: string | null }) {
  const [q, setQ] = useState(first ?? "");
  const asked = useRef(false);
  const [busy, setBusy] = useState(false);
  const [r, setR] = useState<(TryResult & { cached?: boolean }) | null>(null);
  const [error, setError] = useState<string | null>(null);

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
      <h2>Ask Gemini about this appliance</h2>
      <div className="card">
        <p style={{ marginTop: 0 }}>
          Type what someone says about it. Gemini turns it into one of the checks below, code runs the check and decides the verdict, and Gemini explains it.
          Every number Gemini writes must come from the code&apos;s results, or its words are not shown.
          {sample && " For the sample house, Gemini and these checks read the 4 published days in the file, so their daily totals differ from the 29-day pace above."}
        </p>
        <form
          className="ask"
          onSubmit={(e) => {
            e.preventDefault();
            ask(q);
          }}
        >
          <input value={q} onChange={(e) => setQ(e.target.value)} maxLength={300} placeholder="e.g. It's mostly used in the evening." aria-label="A claim about this appliance" />
          <button className="btn primary" disabled={busy || !q.trim()}>
            {busy ? "Asking…" : "Check this claim"}
          </button>
          <button type="button" className="btn" disabled={busy} onClick={() => ask(null)}>
            Just read this meter
          </button>
        </form>
        <div className="chips">
          {EXAMPLES.map((x) => (
            <button key={x} type="button" className="chip" disabled={busy} onClick={() => (setQ(x), ask(x))}>
              {x}
            </button>
          ))}
        </div>
        <p className="muted" style={{ marginBottom: 0, fontSize: 13 }}>
          Sent to the server: the summary above and the list of uses (start, end, kWh, average watts, outdoor °C), not the raw readings. Gemini&apos;s free tier
          allows 20 requests a day per model, so live runs are capped; the sample house has recorded runs to fall back on, and each answer says which it is.
        </p>
        {error && <p className="err">{error}</p>}
      </div>

      {r && (
        <div className="card ai-answer">
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <SourceLine r={r} />
            {r.question && <span className="muted">“{r.question}”</span>}
            {r.source === "recorded" && (
              <button type="button" className="btn" disabled={busy} onClick={() => ask(r.question, true)}>
                {busy ? "Asking…" : "Run it live"}
              </button>
            )}
          </div>
          {r.reason && <p className="muted" style={{ margin: "8px 0" }}>{r.reason}</p>}
          {r.answer ? (
            <>
              {r.answer.appliance && (
                <p style={{ margin: "10px 0 4px" }}>
                  <b>Probably:</b> {r.answer.appliance}
                </p>
              )}
              <p style={{ margin: "4px 0" }}>
                <b>Tested as:</b> {r.check ? r.check.claim : r.answer.claimTested}{" "}
                {r.verdict ? <span className={`pill-v ${VERDICT_CLASS[r.verdict]}`}>{VERDICT_LABEL[r.verdict]}</span> : r.answer.basedOn === "none" ? <span className="pill-v muted">A meter can&apos;t test this</span> : null}
              </p>
              <p style={{ margin: "8px 0" }}>{r.answer.explanation}</p>
              <p className="muted" style={{ margin: "4px 0" }}>
                Next: {r.answer.nextStep}
              </p>
            </>
          ) : (
            <p style={{ margin: "8px 0" }}>
              {r.question ? "Without Gemini, typed claims can't be turned into a check, but the fixed checks on this page are code-only and still work." : "The fixed checks on this page are code-only and still work."}
            </p>
          )}
          {r.check && (
            <div className="codecheck">
              <b>The check code ran</b> <span className={`pill-v ${VERDICT_CLASS[r.check.verdict]}`}>{VERDICT_LABEL[r.check.verdict]}</span>
              <p style={{ margin: "4px 0" }}>{r.check.evidence}</p>
              <p className="muted" style={{ margin: 0 }}>Rule: {r.check.rule}</p>
            </div>
          )}
          {r.trace && r.trace.length > 0 && (
            <details>
              <summary>Tool calls Gemini made ({r.trace.length})</summary>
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
