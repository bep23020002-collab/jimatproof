"use client";

import { useRouter } from "next/navigation";
import { changeAbout } from "@/lib/claims";
import type { TryResult } from "@/lib/agent/tryAgent";
import { OneRun } from "./AiSteps";
import { useMemo, useState } from "react";
import type { ToolCallTrace } from "@/lib/agent/gemini";
import type { StepResult } from "@/lib/agent/steps";
import { WINDOWS, windowById } from "@/lib/days";
import { TARIFF_LABEL, type TariffId, savingValue } from "@/lib/tariff";
import type { AppState } from "@/lib/state";
import { EXAMPLES } from "./AskAI";
import SpotTheSaving, { GuardCard, MethodBars } from "./SpotTheSaving";
import { DayChart, DayStrip, type Phase, STRIP_TICKS, UseScatter } from "./charts";
import type { EarlierSummary } from "@/lib/earlier";
import type { Validation } from "@/lib/validate";

const VERDICT_TEXT = {
  verified: "Verified.",
  likely: "Likely, not proven yet.",
  not_verified: "Not verified.",
  waiting: "Waiting for uses after the change.",
  inconclusive: "Not enough normal uses to judge.",
} as const;

const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function fmtDay(day: string) {
  const d = new Date(`${day}T00:00:00Z`);
  return `${DOW[d.getUTCDay()]} ${d.getUTCDate()} ${MON[d.getUTCMonth()]}`;
}
function fmtTime(iso?: string) {
  if (!iso) return "";
  const d = new Date(Date.parse(iso) + 8 * 3_600_000);
  return `${d.getUTCDate()} ${MON[d.getUTCMonth()]} ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")} MYT`;
}
const rm = (v: number) => `RM${v.toFixed(2)}`;

export default function Dashboard({ state, run }: { state: AppState; run: TryResult | null }) {
  const router = useRouter();
  const { facts, experiment: exp, mv, series, dayStats } = state;
  const [sel, setSel] = useState(series.length ? series[series.length - 1].day : "");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const plan = exp.plan;
  const win = plan ? windowById(plan.output.windowId) : null;
  const conflicts = (exp.identify?.output.conflicts ?? []).length;
  // Development test runs (template fallbacks while the feature was being built) stay in data/experiment.json but are not listed.
  const devRun = (t: string) => /\((template|template-guard)\)\.?$/.test(t) || t === "Owner updated household details.";
  const publicLog = exp.log
    .slice()
    .reverse()
    .filter((l) => !devRun(l.text))
    .filter((l, i, arr) => i === 0 || arr[i - 1].text !== l.text);
  const hiddenLog = exp.log.length - publicLog.length;

  async function post(url: string, body: unknown, label: string) {
    setBusy(label);
    setError(null);
    try {
      const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  async function uploadLabel(file: File) {
    setBusy("label");
    setError(null);
    try {
      const fd = new FormData();
      fd.append("photo", file);
      const res = await fetch("/api/label", { method: "POST", body: fd });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  const phaseOf = (day: string): Phase => {
    if (!state.actionDay) return "before";
    if (day === state.transitionDay) return "transition";
    return day >= state.actionDay ? "after" : "before";
  };
  const windowMinutes = win ? { from: (win.fromHour - 8) * 60, to: (win.toHour - 8) * 60 } : undefined;
  const selSeries = series.find((s) => s.day === sel);
  const selStats = dayStats.find((d) => d.day === sel);

  // Money for the measured result: deterministic, on the household's tariff. A projection, labelled as one.
  const mvUse = state.mvUse;
  const measured = useMemo(() => {
    if (!mvUse || mvUse.changePct === null || mvUse.changePct >= 0 || mvUse.overall === "not_verified") return null;
    const baseKwhPerDay = facts.averages[mvUse.plan.windowId]?.applianceKwh ?? 0;
    const kwhPerDay = (baseKwhPerDay * Math.abs(mvUse.changePct)) / 100;
    const month = kwhPerDay * 30;
    return { baseKwhPerDay, kwhPerDay, month, value: savingValue(exp.household.tariff, exp.household.monthKwh, month, { flatSen: exp.household.flatSenPerKwh }) };
  }, [mvUse, facts.averages, exp.household]);

  /** One set of figures on the page: all of the meter's days when they are known, else the published ones. */
  const sig = state.earlier?.record.signature ?? facts.signature;

  /** A plan to change the temperature cannot be proven by a power-per-use test (claims.ts, changeAbout). */
  const refusedPlan = plan ? changeAbout(plan.output.action) === "thermostat_setting" : false;

  const verdict = (() => {
    if (exp.monitorOnly && !plan?.doneAt)
      return {
        cls: "wait",
        tag: "Monitoring",
        big: "My notes said it runs only at night. The agent saw daytime use and asked, and I found that I had described another unit. Nothing was changed here, so it claims no saving.",
        sub: `${facts.billing.applianceMonthKwh} kWh a month on the shared living-room air conditioner, paid by the landlord.${
          state.earlier
            ? ` Tested at ${state.earlier.everyTime.week.tests} moments when nothing had changed (they share most of their days), JimatProof called ${state.earlier.everyTime.week.falseSavings || "none"} of them a saving.`
            : state.validation.power?.daysNeeded
            ? ` With ${state.validation.power.daysNeeded} days of normal use, the checker catches a ${state.validation.power.cutPct}% cut ${Math.round((state.validation.power.points.find((x) => x.days === state.validation.power!.daysNeeded)?.rate ?? 0) * 100)}% of the time (weeks rebuilt from ${state.validation.power.realDays} real days).`
            : ""
        } No change was made, so nothing is claimed.`,
      };
    if (!plan) return { cls: "wait", tag: "Measuring", big: `Learning the normal pattern: ${dayStats.length} meter day${dayStats.length === 1 ? "" : "s"} recorded`, sub: "The agent proposes one change once it has seen normal days. Nothing changes without your approval." };
    if (!plan.approvedAt) return { cls: "wait", tag: "Proposed", big: plan.output.action, sub: "Waiting for the owner's approval." };
    if (!plan.doneAt) return { cls: "wait", tag: "Approved", big: plan.output.action, sub: "Approved. The meter starts checking once the owner says the change is made." };
    if (!mvUse) return { cls: "wait", tag: "Checking", big: "Checking…", sub: "" };
    const pct = mvUse.changePct === null ? "" : `${Math.abs(mvUse.changePct)}%`;
    const map = {
      verified: { cls: "ok", tag: "Verified", big: `${pct} less ${mvUse.plan.metricLabel}${measured ? ` ≈ ${rm(measured.value.savedRm)} a month` : ""}` },
      likely: { cls: "part", tag: "Likely", big: `${pct} less so far — not proven yet` },
      not_verified: { cls: "bad", tag: "Not verified", big: "No clear saving on the meter" },
      waiting: { cls: "wait", tag: "Waiting", big: "Waiting for uses after the change" },
      inconclusive: { cls: "wait", tag: "Not enough data", big: "Need more normal uses to judge" },
    } as const;
    const m = map[mvUse.overall];
    return { ...m, sub: `${plan.output.action} · ${mvUse.rows.filter((r) => r.side === "after").length} use(s) after, ${mvUse.rows.filter((r) => r.side === "before").length} normal use(s) before, in ${mvUse.plan.windowLabel.toLowerCase()}` };
  })();

  return (
    <>
      <header className="top">
        <div className="wrap">
          <div className="brand">
            <b>JimatProof</b>
            <span>real saving, or luck?</span>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <span className="badge">
              <span className="dot" /> Real readings from one air conditioner
            </span>
            <span className="badge">
              {state.writable ? (state.gemini.configured ? "AI: Gemini (live)" : "AI offline: templates") : state.gemini.configured ? "AI: Gemini, live or recorded" : "AI: Gemini (recorded runs)"}
            </span>
            <a className="badge" href="/try" style={{ textDecoration: "none" }}>
              Check a claim →
            </a>
          </div>
        </div>
      </header>

      <main className="wrap">
        {state.earlier?.audit ? (
          <>
            <div className="hero lead">
              <h1>
                “It used {state.earlier.rounds[0]?.plainPct}% less electricity.” <em>Real saving, or luck?</em>
              </h1>
              <p>
People buy “power savers” because of numbers like this. But using less also cuts a bill, and proves nothing about the gadget. JimatProof, a student project, checks a power meter to tell the two
                apart. {run ? <a href="#run">An AI picks the test, code does the numbers</a> : "An AI picks the test, code does the numbers"}, and when it is not sure, it says so.
              </p>
            </div>
            <SpotTheSaving rounds={state.earlier.rounds} audit={state.earlier.audit} totalDays={state.earlier.days.total} />
            {run && <OneRun r={run} />}
            <MethodBars audit={state.earlier.audit} everyTime={state.earlier.everyTime} pauses={state.earlier.pauses} totalDays={state.earlier.days.total} heldOut={state.heldOut} others={state.others} />
            <section className="block">
              <h2>Now check a claim someone made to you</h2>
              <div className="card">
                <b>Type it in plain words, or tap an example.</b> It is checked on the sample house, one air conditioner in Sibu, Malaysia. Not on your home.
                <form className="ask" action="/try" method="get">
                  <textarea rows={2} name="claim" required maxLength={300} onKeyDown={(e) => e.key === "Enter" && !e.shiftKey && (e.preventDefault(), e.currentTarget.form?.requestSubmit())} placeholder="I cleaned the filter on 10 Dec and now it uses 15% less power." aria-label="A claim about the sample air conditioner" />
                  <button className="btn primary">Check it</button>
                </form>
                <p className="muted" style={{ margin: "0 0 8px" }}>
                  {state.gemini.configured
                    ? "An AI (Google Gemini) picks the test, and code runs it on the meter."
                    : "The AI (Google Gemini) is switched off on this public copy: the examples show its recorded answers, and your own sentence is read by simple rules."}
                </p>
                <div className="claims-row">
                  {EXAMPLES.map((q) => (
                    <a key={q} href={`/try?claim=${encodeURIComponent(q)}`}>
                      “{q}”
                    </a>
                  ))}
                </div>
                <p style={{ margin: "14px 0 0" }}>
                  <b>Why check?</b> In 2025 the UK consumer group Which? tested eight plug-in “energy savers” and <a href="https://www.which.co.uk/policy-and-insight/article/illegal-and-potentially-dangerous-scam-eco-plugs-still-widely-available-to-buy-on-online-marketplaces-which-investigation-warns-a6edD7x0ZG5S">found no evidence that they worked</a>. Malaysia&apos;s Energy Commission has{" "}
                  <a href="https://www.st.gov.my/has-any-energy-saving-device-esd-been-approved-energy-commission">never approved one</a>. When UTeM researchers tested one that was advertised to save 15% to 40%, they <a href="https://ijeeas.utem.edu.my/ijeeas/article/view/6093">put the saving at about 3%</a>, or RM5.27 a month, for a device{" "}
                  <a href="https://www.thestar.com.my/news/true-or-not/2026/11/11/quickcheck-can-plug-in-energy-saving-devices-cut-your-electricity-bill">priced at RM200 to RM300</a>. If you buy one and then happen to use less, your bill says that it worked.
                </p>
              </div>
            </section>
            <GuardCard log={exp.guardLog ?? []} />
            <section className="block" style={{ marginBottom: 0 }}>
              <h2>The real house behind it</h2>
              <p style={{ margin: "0 0 4px", maxWidth: 760 }}>
                A GridGuard meter (ESP32) logs the shared living-room air conditioner of a student rental house in Sibu, Sarawak, about every 10 seconds. The agent read
                the meter, saw daytime use where my notes said “only at night” (I had described another unit), priced it, and proposed one change, which code then refused.
              </p>
            </section>
          </>
        ) : (
          <div className="hero">
            <h1>An energy agent that only claims savings it can prove — with a real meter.</h1>
          </div>
        )}

        <div className="verdict">
          <span className={`tag ${verdict.cls}`}>{verdict.tag}</span>
          <span className="big">{verdict.big}</span>
          <span className="sub">{verdict.sub}</span>
        </div>
        <div className="summary">
          <div>
            <b>What the meter found</b>
            <span>
              The shared living-room air conditioner runs about {facts.billing.pace.perDay} kWh a day — {facts.billing.pace.sharePct.day}% of it between 08:00 and
              18:00 — at about {state.earlier?.signature.whileRunningW ?? facts.signature.stepW} W while running.
            </span>
          </div>
          <div>
            <b>What it costs</b>
            <span>
              {facts.billing.landlord
                ? `${rm(facts.billing.landlord.applianceMonthRmMin)}–${rm(facts.billing.landlord.applianceMonthRmMax)} a month on the landlord's bill${facts.billing.onSubMeterRm !== null ? `; ${rm(facts.billing.onSubMeterRm)} if it were billed like the tenants' rooms` : ""}.`
                : `${rm(((facts.billing.applianceMonthKwh * facts.billing.averageSenPerKwh) / 100))} a month at ${facts.billing.averageSenPerKwh} sen/kWh.`}{" "}
              Nobody who uses it sees this.
            </span>
          </div>
          <div>
            <b>What it would check</b>
            <span>
              {plan ? plan.output.action : "One change, once it has seen normal days."} Any change is checked use by use against the same outdoor temperature — and the
              checker is tested on days when nothing changed.
            </span>
          </div>
        </div>
        {error && <p className="err">{error}</p>}

        <details className="audit">
          <summary>
            See the agent at work on this house: identify, price, propose, check
            <small>Six steps, with every Gemini answer, tool call and correction.</small>
          </summary>
          <div className="steps" style={{ marginTop: 12 }}>
            {/* 1. Identify */}
            <Step n={1} done={Boolean(exp.identify)} title="Identify the appliance from its power signature">
              {exp.identify ? (
                <>
                  <p>
                    <b>{exp.identify.output.appliance}</b> · confidence {exp.identify.output.confidence}
                  </p>
                  <ul>
                    {exp.identify.output.evidence.map((e, i) => (
                      <li key={i}>{e}</li>
                    ))}
                  </ul>
                  {(exp.identify.output.conflicts ?? []).length > 0 && (
                    <div className="conflict">
                      <b>The meter disagrees with what the owner told us</b>
                      <p className="muted" style={{ margin: "4px 0" }}>
                        Owner: “{exp.household.notes}”
                      </p>
                      <ul>
                        {exp.identify.output.conflicts.map((c, i) => (
                          <li key={i}>{c}</li>
                        ))}
                      </ul>
                      <p className="muted" style={{ margin: 0 }}>
                        The agent does not pick a side: it asks, and nothing is proposed until this is settled.
                      </p>
                    </div>
                  )}
                  <p className="muted">Question for the owner: {exp.identify.output.questionForOwner}</p>
                  {(exp.corrections ?? []).length > 0 && (
                    <details className="math">
                      <summary>The meter and its owner disagreed, and both were corrected ({(exp.corrections ?? []).length} times, on the record)</summary>
                  {(exp.corrections ?? []).map((c, i) =>
                    c.kind === "owner-corrects-agent" ? (
                      <div key={i} className="card" style={{ margin: "8px 0" }}>
                        <b>Settled {fmtTime(c.at)}: the owner corrected the agent</b>
                        <p className="muted" style={{ margin: "4px 0" }}>Agent had said: “{c.agentSaid}”</p>
                        <p style={{ margin: 0 }}>Owner: “{c.ownerSaid}”</p>
                        {c.followUp && <p className="muted" style={{ margin: "6px 0 0" }}>Later: {c.followUp}</p>}
                      </div>
                    ) : (
                      <div key={i} className="card" style={{ margin: "8px 0" }}>
                        <b>Settled {fmtTime(c.at)}: the meter corrected the owner&apos;s account</b>
                        <p className="muted" style={{ margin: "4px 0" }}>Owner said: “{c.ownerSaid}”</p>
                        <p className="muted" style={{ margin: "4px 0" }}>
                          What the meter showed then, from the few days it had read so far (the 29-day shares above came later):
                        </p>
                        <ul>
                          {c.meterShowed.map((m, j) => (
                            <li key={j}>{m}</li>
                          ))}
                        </ul>
                        <p style={{ margin: 0 }}>Owner now: “{c.ownerNow}”</p>
                        {c.followUp && <p className="muted" style={{ margin: "6px 0 0" }}>Later: {c.followUp}</p>}
                      </div>
                    ),
                  )}
                    </details>
                  )}
                  <Source r={exp.identify} />
                </>
              ) : (
                <p>The agent looks at the step size, run lengths, thermostat pauses and time of day — not the raw readings.</p>
              )}
              <details className="math">
                <summary>Show the pattern the meter found{state.earlier ? ` (all ${state.earlier.days.total} days)` : ""}</summary>
                <table className="t">
                  <tbody>
                    <tr><td>Power while running</td><td className="r">{sig.stepW} W (most runs {sig.stepP10W}–{sig.stepP90W} W)</td></tr>
                    <tr><td>Standby</td><td className="r">{sig.standbyW} W</td></tr>
                    <tr><td>Typical run / longest run</td><td className="r">{sig.medianRunMin} / {sig.longestRunMin} min</td></tr>
                    <tr><td>Typical pause within a use (a pause of over 20 min starts a new use)</td><td className="r">{sig.medianPauseMin} min</td></tr>
                    <tr><td>Runs / uses</td><td className="r">{sig.runCount} / {sig.sessionCount}</td></tr>
                    <tr><td>Hours running / energy in all the readings so far</td><td className="r">{sig.totalOnHours} h / {sig.totalKwh} kWh (some night hours are missing; the daily pace in step 2 uses only covered hours)</td></tr>
                    <tr>
                      <td>Share of running time by time of day</td>
                      <td className="r">
                        {["00–03", "03–06", "06–09", "09–12", "12–15", "15–18", "18–21", "21–24"].map((b, i) => `${b} ${Math.round(sig.hourShare[i] * 100)}%`).join(" · ")}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </details>
              <p>
                Owner says: <b>{exp.applianceConfirmed ?? "not confirmed yet"}</b>
              </p>
              {exp.spec && state.specCheck && (
                <div className="card" style={{ marginTop: 8 }}>
                  <b>Published spec vs the meter</b>{" "}
                  <span className={state.specCheck.withinRange ? "ok-t" : state.specCheck.withinRange === false ? "bad-t" : "muted"}>
                    {state.specCheck.withinRange ? "✓ consistent" : state.specCheck.withinRange === false ? "✗ not consistent" : ""}
                  </span>
                  <p className="mono" style={{ margin: "6px 0" }}>
                    {exp.spec.model}: {exp.spec.inverter ? "inverter" : "fixed speed"}
                    {exp.spec.minInputW !== null && exp.spec.maxInputW !== null ? `, input ${exp.spec.minInputW}–${exp.spec.maxInputW} W` : ""}
                    {exp.spec.ratedInputW !== null ? `, rated ${exp.spec.ratedInputW} W` : ""}
                    {exp.spec.cspf !== null ? `, CSPF ${exp.spec.cspf}` : ""}
                  </p>
                  <p style={{ margin: "6px 0" }}>{state.specCheck.summary}</p>
                  <p className="muted" style={{ margin: 0 }}>
                    Source: <a href={exp.spec.sourceUrl}>{exp.spec.source}</a> · {exp.spec.readBy}
                    {exp.spec.checkedOnLabel ? " · model confirmed on the unit's label" : " · model not yet confirmed on the unit's label"}
                  </p>
                </div>
              )}
              {exp.label ? (
                <div className="card" style={{ marginTop: 8 }}>
                  <b>Rating label check</b>{" "}
                  <span className={exp.label.output.verdict === "match" ? "ok-t" : exp.label.output.verdict === "mismatch" ? "bad-t" : "muted"}>
                    {exp.label.output.verdict === "match" ? "✓ matches the meter" : exp.label.output.verdict === "mismatch" ? "✗ does not match" : "could not compare"}
                  </span>
                  <p className="mono">
                    Label: {exp.label.output.label.ratedInputW ?? "?"} W rated input, {exp.label.output.label.ratedCurrentA ?? "?"} A,{" "}
                    {exp.label.output.label.coolingCapacity ?? "capacity n/a"} · Meter: {exp.label.output.measuredW} W while running
                    {exp.label.output.differencePct !== null ? ` (${exp.label.output.differencePct > 0 ? "+" : ""}${exp.label.output.differencePct}%)` : ""}
                  </p>
                  <p className="muted">{exp.label.output.label.notes}</p>
                  <Source r={exp.label} />
                </div>
              ) : null}
              {state.writable && (
                <div className="btns">
                  <button className="btn" disabled={!!busy} onClick={() => post("/api/agent", { step: "identify" }, "identify")}>
                    {busy === "identify" ? "Thinking…" : exp.identify ? "Identify again" : "Identify the appliance"}
                  </button>
                  <button
                    className="btn"
                    disabled={!!busy}
                    onClick={() => {
                      const t = window.prompt("What is the appliance on this meter?", exp.applianceConfirmed ?? "Air conditioner");
                      if (t !== null) post("/api/experiment", { op: "confirm-appliance", text: t }, "confirm");
                    }}
                  >
                    Confirm appliance
                  </button>
                  <label className="btn">
                    {busy === "label" ? "Reading label…" : "Upload rating-label photo"}
                    <input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => e.target.files?.[0] && uploadLabel(e.target.files[0])} />
                  </label>
                </div>
              )}
            </Step>

            {/* 2. Price */}
            <Step n={2} done title="Price it on the real tariff">
              <div className="grid2">
                <div>
                  <div className="kpi">
                    {facts.billing.applianceMonthKwh} kWh/month
                    <small>
                      at the pace of the normal days so far ({facts.billing.pace.perDay} kWh/day; see the math)
                    </small>
                  </div>
                </div>
                <div>
                  <div className="kpi">
                    {facts.billing.landlord
                      ? `${rm((30 * facts.billing.landlord.senMin) / 100)}–${rm((30 * facts.billing.landlord.senMax) / 100)}`
                      : rm(facts.billing.rmPer30KwhSaved)}
                    <small>
                      what 1 kWh less per day (30 kWh/month) is worth{facts.billing.landlord ? " to the landlord, who pays this bill" : " on this bill"}
                    </small>
                  </div>
                </div>
              </div>
              {facts.billing.landlord && (
                <p>
                  <b>Who pays:</b> the landlord, on the house&apos;s SEB bill. This air conditioner costs the landlord about{" "}
                  <b>
                    {rm(facts.billing.landlord.applianceMonthRmMin)}–{rm(facts.billing.landlord.applianceMonthRmMax)} a month
                  </b>{" "}
                  ({facts.billing.landlord.senMin}–{facts.billing.landlord.senMax} sen/kWh after the 25% Sarawak discount; the exact rate depends on the whole
                  house&apos;s use, which is not published). The tenants do not see this cost.
                </p>
              )}
              <p>
                {exp.household.tariff === "flat" ? "The owner's own room (for context)" : "Household"}: {exp.household.monthKwh} kWh/month on {TARIFF_LABEL[exp.household.tariff]}
                {exp.household.tariff === "flat" ? ` at ${exp.household.flatSenPerKwh ?? 35} sen/kWh` : ""} —{" "}
                <span className="muted">{exp.household.monthKwhSource}</span>. Bill ≈ {rm(facts.billing.monthBillRm)} ({facts.billing.averageSenPerKwh} sen/kWh
                {exp.household.tariff === "flat" ? "" : " on average"}).
              </p>
              {facts.billing.sebSenSameUse !== null && (
                <p className="muted">
                  For comparison, SEB Tariff D charges {facts.billing.sebSenSameUse} sen/kWh for the same monthly use (before the 25% Sarawak discount).
                  Renters on a sub-meter pay the landlord&apos;s price, so every kWh they save is worth more to them.
                </p>
              )}
              {facts.billing.lowerBand && (
                <p>
                  <b>Band edge:</b> SEB charges the <i>whole</i> month at one band rate. {facts.billing.lowerBand.kwh} kWh less this month would move every unit
                  down to {facts.billing.lowerBand.toSen} sen.
                </p>
              )}
              <details className="math">
                <summary>Show the math</summary>
                {facts.billing.landlord ? (
                  <pre>
                    {`Pace: each part of the day is averaged over the days whose readings cover it (the meter often drops offline at night):
${facts.billing.pace.parts.map((p) => `  ${p.label}: ${p.kwhPerDay} kWh/day over ${p.days} day(s)${p.days < 2 ? "  (only one day: the meter is often offline at night)" : ""}`).join("\n")}
  = ${facts.billing.pace.perDay} kWh/day × 30 = ${facts.billing.applianceMonthKwh} kWh/month
${facts.billing.onSubMeterRm !== null ? `On the tenants' flat sub-meter rate (${exp.household.flatSenPerKwh} sen/kWh) the same use would cost ${rm(facts.billing.onSubMeterRm)} a month.\n` : ""}`}
                    {`This air conditioner: ${facts.billing.applianceMonthKwh} kWh/month.
On the landlord's SEB Tariff D bill one kWh costs between:
  ${facts.billing.landlord.senMin} sen  = 18 sen (lowest band) × 0.75 (Sarawak 25% discount)
  ${facts.billing.landlord.senMax} sen  ≈ 31.5 sen (top band) × 1.08 (SST above 600 kWh) × 0.75
SEB charges the whole month at the rate of the band the house's total falls in; that total is not published, so the cost is a range:
  ${facts.billing.applianceMonthKwh} kWh × ${facts.billing.landlord.senMin}–${facts.billing.landlord.senMax} sen = ${rm(facts.billing.landlord.applianceMonthRmMin)}–${rm(facts.billing.landlord.applianceMonthRmMax)} a month.`}
                  </pre>
                ) : (
                  <>
                    <pre>{facts.billing.bandNote}</pre>
                    <BillLines tariff={exp.household.tariff} monthKwh={exp.household.monthKwh} flatSen={exp.household.flatSenPerKwh} />
                  </>
                )}
              </details>
            </Step>

            {/* 3. Propose */}
            <Step n={3} done={Boolean(plan)} title="Propose one change that fits the household">
              {plan ? (
                <>
                  <p>
                    <b>{plan.output.action}</b>
                  </p>
                  {(() => {
                    const expected = (
                      <>
                  <p>{plan.output.why}</p>
                  <div className="grid2">
                    <div className="kpi">
                      {plan.output.estimate.predictedPerUse ?? "—"} {plan.output.estimate.unit}
                      <small>
                        predicted {plan.output.estimate.metricLabel} (normal: {plan.output.estimate.baselinePerUse ?? "—"} {plan.output.estimate.unit} over{" "}
                        {plan.output.estimate.usesSoFar} uses), {plan.output.estimate.predictedPct}% less
                      </small>
                    </div>
                    <div className="kpi">
                      {plan.output.estimate.monthRmRange
                        ? `${rm(plan.output.estimate.monthRmRange[0])}–${rm(plan.output.estimate.monthRmRange[1])}/month`
                        : `≈ ${rm(plan.output.estimate.monthRm ?? 0)}/month`}
                      <small>
                        projection: {plan.output.estimate.predictedSavingKwhPerDay} kWh/day × 30 on the whole bill — not a measurement
                      </small>
                    </div>
                  </div>
                  <p className="muted">Assumption: {plan.output.estimate.assumption}</p>
                      </>
                    );
                    return refusedPlan ? (
                      <details className="math">
                        <summary>What Gemini expected this to save (not used: the plan is refused)</summary>
                        {expected}
                      </details>
                    ) : (
                      expected
                    );
                  })()}
                  {plan.output.firstIdea && (
                    <div className="conflict">
                      <b>The agent changed its mind after code checked its first idea</b>
                      <p style={{ margin: "4px 0" }}>
                        First idea: “{plan.output.firstIdea.action}” (about {plan.output.firstIdea.reductionPct}% less).
                      </p>
                      <p style={{ margin: 0 }}>Code: {plan.output.firstIdea.codeSaid}</p>
                    </div>
                  )}
                  {refusedPlan ? (
                    <div className="conflict">
                      <b>Code refuses this plan.</b> Gemini wrote: <s>“{plan.output.howToVerify}”</s> A temperature setting mostly changes how long the machine runs, and this test cannot judge that. I found this out after the
                      run, on 24 Dec, so the rule is new. A{" "}
                      <a href="https://github.com/bep23020002-collab/jimatproof/blob/main/docs/switchback-plan.md">different test</a> is planned for it.
                    </div>
                  ) : (
                    <p>How it will be checked: {plan.output.howToVerify}</p>
                  )}
                  <p className="muted">The {plan.output.reductionPct}% is Gemini&apos;s assumption, not a measurement and not an official figure. So is the current setting: nobody had told it. Nobody knows yet what 25 °C would save here.</p>
                  {state.planCheck?.power && !refusedPlan && (
                    <div className="conflict" style={{ borderColor: "var(--line)" }}>
                      <b>Code checks the plan:</b>{" "}
                      {(() => {
                        const pc = state.planCheck!;
                        const pw = pc.power!;
                        const can = pw.daysNeeded !== null;
                        const says = pc.daysClaimed === 0 ? "says this meter cannot prove it within four weeks" : `says ${pc.daysClaimed} days would show it`;
                        const size =
                          pc.basedOnCutPct === pc.cutPct
                            ? `a ${pc.cutPct}% cut`
                            : `a ${pc.basedOnCutPct}% cut (the next smaller size tested; ${pc.cutPct}% was not tested, and a smaller cut is never easier to catch)`;
                        const rates = pw.points.filter((x) => x.days >= 14).map((x) => `${Math.round(x.rate * 100)}% of the time with ${x.days} days`).join(", ");
                        const agrees = can ? pc.daysClaimed >= pw.daysNeeded! : pc.daysClaimed === 0;
                        return can
                          ? `Gemini expects a ${pc.cutPct}% cut and ${says}. In weeks rebuilt from ${pw.realDays} real days of this meter, ${size} in this window is caught ${rates}, so the checker needs about ${pw.daysNeeded} days of normal use. ${agrees ? "The plan agrees." : "The plan does not agree."} That is the best case: the code cut the watts themselves, and a warmer setting mostly makes the compressor stop for longer.`
                          : `Gemini expects a ${pc.cutPct}% cut and ${says}. ${agrees ? "The checker agrees" : "The checker disagrees"}: in weeks rebuilt from ${pw.realDays} real days of this meter, ${size} in this window is caught only ${rates} (80% needed). ${pc.basedOnCutPct <= 10 ? "JimatProof calls nothing under 10% a saving, and a true 10% cut lands on either side of that line. " : ""}${pc.weekCutPct !== null ? `A week of data can show a cut of about ${pc.weekCutPct}% or more` : "A week of data is not enough for any cut up to 40%"}${pc.twoWeekCutPct !== null && pc.twoWeekCutPct !== pc.weekCutPct ? `; two weeks, about ${pc.twoWeekCutPct}% or more.` : "."} So if this change is made, expect "Not proven" unless it saves much more than Gemini predicts — and the page will say so.`;
                      })()}
                    </div>
                  )}
                  <p className="muted">Risks: {plan.output.risks}</p>
                  {plan.output.messageDraft && (
                    <details className="math">
                      <summary>Draft message for the people who use it (not sent)</summary>
                      <p style={{ whiteSpace: "pre-wrap" }}>{plan.output.messageDraft}</p>
                    </details>
                  )}
                  {plan.output.askOwner && (
                    <p>
                      <b>The agent asks:</b> {plan.output.askOwner}{" "}
                      <span className="muted">(Until the owner answers, any current setting named in the plan is the agent&apos;s assumption, not something the owner said or the meter measured.)</span>
                    </p>
                  )}
                  <Source r={plan} />
                </>
              ) : (
                <p>The agent compares options with deterministic tools (window averages, sessions, the bill) and picks one change. It cannot invent numbers.</p>
              )}
              {state.writable && (
                <div className="btns">
                  <button
                    className="btn"
                    disabled={!!busy || !!plan?.approvedAt || conflicts > 0}
                    onClick={() => post("/api/agent", { step: "plan" }, "plan")}
                  >
                    {busy === "plan" ? "Comparing options…" : plan ? "Ask for a different plan" : "Ask the agent for a plan"}
                  </button>
                  {conflicts > 0 && <span className="muted">Settle the owner/meter disagreement in step 1 first.</span>}
                </div>
              )}
            </Step>

            {/* 4. Approve */}
            <Step n={4} done={Boolean(plan?.approvedAt)} title="Owner approves (nothing happens without it)">
              {plan?.approvedAt ? <p>Approved {fmtTime(plan.approvedAt)}.</p> : <p>The owner reads the plan and approves it, or asks for another.</p>}
              {state.writable && plan && !plan.approvedAt && (
                <div className="btns">
                  <button className="btn primary" disabled={!!busy} onClick={() => post("/api/experiment", { op: "approve" }, "approve")}>
                    Approve this plan
                  </button>
                </div>
              )}
            </Step>

            {/* 5. Change */}
            <Step n={5} done={Boolean(plan?.doneAt)} title="Owner makes the change">
              {plan?.doneAt ? (
                <p>
                  Change made {fmtTime(plan.doneAt)}. First full day measured: <b>{state.actionDay ? fmtDay(state.actionDay) : "—"}</b>
                  {state.transitionDay ? ` (${fmtDay(state.transitionDay)} is left out: the change was made part-way through the window).` : "."}
                </p>
              ) : (
                exp.monitorOnly ? (
                  <p>
                    <b>Monitor only.</b> {exp.monitorOnly.reason} No change has been made, so no saving is claimed.
                  </p>
                ) : (
                  <p>The relay on this meter is not used: the owner changes the setting on the air conditioner and presses the button.</p>
                )
              )}
              {state.writable && plan?.approvedAt && (
                <div className="btns">
                  {!plan.doneAt ? (
                    <button className="btn primary" disabled={!!busy} onClick={() => post("/api/experiment", { op: "done" }, "done")}>
                      I made the change now
                    </button>
                  ) : (
                    <button className="btn" disabled={!!busy} onClick={() => post("/api/experiment", { op: "undo-done" }, "undo")}>
                      Undo
                    </button>
                  )}
                </div>
              )}
            </Step>

            {/* 6. Verify */}
            <Step n={6} done={mvUse?.overall === "verified"} title="Verify with the meter, use by use">
              {mvUse ? (
                <>
                  <p>
                    <b>{VERDICT_TEXT[mvUse.overall]}</b>{" "}
                    {mvUse.changePct !== null && (
                      <span className={mvUse.changePct < 0 ? "ok-t" : "bad-t"}>
                        {mvUse.changePct > 0 ? "+" : ""}
                        {mvUse.changePct}% {mvUse.plan.metricLabel}
                      </span>
                    )}
                    {mvUse.test && <span className="muted"> · p = {mvUse.test.p}</span>}
                  </p>
                  <UseScatter result={mvUse} />
                  <table className="t">
                    <thead>
                      <tr>
                        <th>Use</th>
                        <th>Side</th>
                        <th className="r">Minutes</th>
                        <th className="r">kWh</th>
                        <th className="r">Avg W</th>
                        <th className="r">Outside</th>
                        <th className="r">vs normal</th>
                      </tr>
                    </thead>
                    <tbody>
                      {mvUse.rows.map((u) => (
                        <tr key={u.id}>
                          <td>{fmtTime(new Date(u.start).toISOString()).replace(" MYT", "")}</td>
                          <td className={u.side === "after" ? "" : "muted"}>{u.side === "after" ? "after" : "normal"}</td>
                          <td className="r">{u.minutes}</td>
                          <td className="r">{u.kwh}</td>
                          <td className="r">{u.avgW}</td>
                          <td className="r">{u.tempC === null ? "—" : `${u.tempC}°C`}{u.rainMm ? ` · ${u.rainMm}mm` : ""}</td>
                          <td className={`r ${u.side === "after" ? (u.lower ? "ok-t" : "bad-t") : "muted"}`}>
                            {u.adjusted !== null && mvUse.weatherAdjusted ? `${Math.round(u.adjusted * 100)}%` : u.side === "after" ? (u.lower ? "lower" : "not lower") : ""}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <details className="math" open>
                    <summary>Show the math</summary>
                    <pre>
                      {`Compared: ${mvUse.plan.metricLabel} for uses that start in ${mvUse.plan.windowLabel.toLowerCase()}.
${mvUse.notes.join("\n")}
Median before: ${mvUse.medianBefore ?? "n/a"} · median after: ${mvUse.medianAfter ?? "n/a"} · change ${mvUse.changePct ?? "n/a"}% (predicted −${mvUse.plan.predictedPct ?? "?"}%)
${mvUse.test ? `Permutation test: shuffled the before/after labels ${mvUse.test.iterations.toLocaleString()} times; a gap at least this large happened by chance in p = ${mvUse.test.p} of them.` : "Permutation test: not run yet."}
${mvUse.rule}
${measured ? `Projection (not measured): ${Math.abs(mvUse.changePct ?? 0)}% of ${measured.baseKwhPerDay} kWh/day = ${measured.kwhPerDay.toFixed(2)} kWh/day × 30 = ${measured.month.toFixed(1)} kWh/month → bill ${rm(measured.value.billBefore.totalRm)} → ${rm(measured.value.billAfter.totalRm)} = ${rm(measured.value.savedRm)}/month${measured.value.crossesBand ? " (crosses an SEB band edge)" : ""}` : ""}`}
                    </pre>
                  </details>
                  {mv && (
                    <details className="math">
                      <summary>Daily totals in this window (context)</summary>
                      <table className="t">
                        <tbody>
                          {[...mv.baseline.days.map((d) => ({ ...d, side: "normal" })), ...mv.reporting.days.map((d) => ({ ...d, side: "after" }))].map((d) => (
                            <tr key={d.day}>
                              <td>{fmtDay(d.day)}</td>
                              <td className="muted">{d.side}</td>
                              <td className="r">{d.value ?? "—"} kWh</td>
                              <td className="muted">{d.excluded ?? ""}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </details>
                  )}
                  {exp.explain && (
                    <div className="card" style={{ marginTop: 10 }}>
                      <b>{exp.explain.output.headline}</b>
                      <ul>
                        {exp.explain.output.perUse.map((p) => (
                          <li key={p.use}>
                            {p.use}: {p.explanation}
                          </li>
                        ))}
                      </ul>
                      <p className="muted">Next: {exp.explain.output.nextStep}</p>
                      <Source r={exp.explain} />
                    </div>
                  )}
                  {state.writable && (
                    <div className="btns">
                      <button className="btn" disabled={!!busy} onClick={() => post("/api/agent", { step: "explain" }, "explain")}>
                        {busy === "explain" ? "Explaining…" : "Ask the agent to explain the result"}
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <>
                  <p>
                    {exp.monitorOnly ? <b>No change has been made, so nothing is claimed. </b> : null}
                    After a change, every use of the air conditioner is compared with normal uses at the same outdoor temperature (Sibu, hourly). A
                    luck check (a permutation test that shuffles whole days) says how often chance alone would look this good. It is called verified only when uses are clearly lower on at least two
                    days.
                  </p>
                  <ValidationPanel v={state.validation} earlier={state.earlier} />
                </>
              )}
            </Step>
          </div>
        </details>

        {state.writable && <Household state={state} busy={busy} onSave={(b) => post("/api/experiment", { op: "household", ...b }, "household")} />}

        <section className="block">
          <h2>How it works</h2>
          <div className="grid2">
            <div className="card">
              <b>Code does the numbers</b>
              <ul>
                <li>Appliance runs, daily energy, data coverage and the before/after test are plain TypeScript with unit tests.</li>
                <li>Bills use the official SEB Tariff D bands (whole month at one band rate, SST above 600 kWh, the 2026–27 Sarawak 25% discount) and TNB&apos;s July 2025 tariff.</li>
                <li>Projections are labelled as projections. Only meter days count as proof.</li>
              </ul>
            </div>
            <div className="card">
              <b>The AI (Gemini) reads, chooses and explains</b>
              <ul>
                <li>Names the appliance from its power signature.</li>
                <li>Checks what people say against the meter, and asks when they disagree.</li>
                <li>Chooses one change that fits the household, calling the tools above, and explains results.</li>
                <li>
                  A number guard checks every figure Gemini writes against the numbers code computed (exactly or rounded); if one is missing, the answer is
                  rejected. It checks where a number comes from, not whether it is used well — recommended settings such as 25 °C are choices, not measurements.
                </li>
                <li>Gemini receives summaries only — never the raw readings.</li>
              </ul>
            </div>
          </div>
          <div className="card" style={{ marginTop: 12 }}>
            <b>Built before vs during the hackathon</b>
            <table className="t">
              <tbody>
                <tr>
                  <td>Before (existing, reused as a data source)</td>
                  <td>GridGuard ESP32 meter hardware, firmware and its Google Drive logging (the author&apos;s final-year project).</td>
                </tr>
                <tr>
                  <td>During (new, from 21 Dec 2026)</td>
                  <td>This app: appliance detection, tariff engine, before/after verification and its cheating tests, the Gemini agent and tools, the number guard, this dashboard. The day-by-day charts show readings from 19 Dec 2026 on; the 29-day results also use this meter's earlier readings from 24 Nov, kept private (only aggregates are published).</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <details className="audit">
          <summary>
            For auditors: the published days, every rejected AI answer, the full log
            <small>Raw evidence behind this page. Nothing here is needed to use it.</small>
          </summary>
        <section className="block">
          <h2>What the meter saw, day by day (08:00 → 08:00)</h2>
          <div className="card">
            <div className="axis">
              <span />
              <span className="ticks">
                {STRIP_TICKS.map((t, i) => (
                  <span key={i}>{t}</span>
                ))}
              </span>
              <span style={{ textAlign: "right" }}>Whole day</span>
            </div>
            <div className="strips">
              {series.map((s) => {
                const st = dayStats.find((d) => d.day === s.day)!;
                const w = st.windows[win?.id ?? "all"];
                const ph = phaseOf(s.day);
                return (
                  <button key={s.day} className={`strip ${sel === s.day ? "sel" : ""}`} onClick={() => setSel(s.day)}>
                    <span className="d">
                      {fmtDay(s.day)}
                      <small>{ph === "after" ? "after the change" : ph === "transition" ? "change made today" : "normal day"}</small>
                    </span>
                    <DayStrip s={s} phase={ph} window={windowMinutes} />
                    <span className="n">
                      {st.windows.all.applianceKwh.toFixed(2)} kWh · {st.windows.all.onHours.toFixed(1)} h
                      <small>
                        {win && win.id !== "all" ? `${win.label.split(" (")[0].toLowerCase()} ${w.applianceKwh.toFixed(2)} kWh · ` : ""}
                        {s.until < 1440 ? "part of the day recorded" : `${Math.round(st.windows.all.coverage * 100)}% of readings`}
                      </small>
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="legend">
              <span><i style={{ background: "var(--before)" }} />air conditioner running, normal days</span>
              <span><i style={{ background: "var(--after)" }} />running, after the change</span>
              {win && <span><i style={{ background: "var(--accent-soft)" }} />measured window</span>}
              <span><i style={{ background: "var(--line)" }} />no readings (meter offline)</span>
            </div>
            {selSeries && (
              <div style={{ marginTop: 14 }}>
                <div className="muted" style={{ fontSize: 13, marginBottom: 4 }}>
                  {fmtDay(sel)} — {state.hourlyOnly ? "average power each hour" : "power every 2 minutes"} ·{" "}
                  <a href={`/data/${sel}`}>{state.hourlyOnly ? "download the hourly totals (CSV)" : "download the raw readings (CSV)"}</a>
                  {!state.files.find((f) => f.day === sel)?.published && " (private local file)"}
                </div>
                <DayChart s={selSeries} />
                {selStats && (
                  <table className="t">
                    <thead>
                      <tr>
                        <th>Window</th>
                        <th className="r">Appliance kWh</th>
                        <th className="r">Hours running</th>
                        <th className="r">Readings present</th>
                      </tr>
                    </thead>
                    <tbody>
                      {WINDOWS.map((w) => (
                        <tr key={w.id}>
                          <td>{w.label}</td>
                          <td className="r">{selStats.windows[w.id].applianceKwh.toFixed(2)}</td>
                          <td className="r">{selStats.windows[w.id].onHours.toFixed(2)}</td>
                          <td className="r">{Math.round(selStats.windows[w.id].coverage * 100)}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}
          </div>
        </section>

          <section className="block">
            <h2>Answers code rejected</h2>
          {(exp.guardLog ?? []).length > 0 && (
            <div className="card" style={{ marginTop: 12 }}>
              <b>The number guard at work</b>
              <p className="muted" style={{ margin: "4px 0" }}>
                Answers Gemini gave that code rejected: a figure the code never computed, or a plan the meter could not prove. A rejected answer never replaces an accepted one.
              </p>
              {(exp.guardLog ?? []).map((g, i) => (
                <details key={i} className="math">
                  <summary>
                    {fmtTime(g.at)} · {g.step} · {g.model ?? "Gemini"} · {g.unknown.replace("Number guard rejected figures not in the facts: ", "rejected: ")}
                  </summary>
                  <pre className="mono">{JSON.stringify(g.draft, null, 2)}</pre>
                </details>
              ))}
            </div>
          )}
          <div className="card" style={{ marginTop: 12 }}>
            <b>Data</b>
            <p className="muted" style={{ margin: "6px 0" }}>
              {state.hourlyOnly
                ? "Hourly totals from GridGuard 001 (the 10-second readings are kept private, and every use time on this page is rounded to the hour, so nobody can tell when the housemates are home; all results were computed from the full readings). Download:"
                : "Readings from GridGuard 001, exported each day from its Google Drive log (timestamp and watts only). Download:"}{" "}
              {state.files
                .filter((f) => f.published)
                .map((f, i) => (
                  <span key={f.day}>
                    {i ? " · " : ""}
                    <a href={`/data/${f.day}`}>{f.day}</a>
                  </span>
                ))}
            </p>
          </div>
          </section>
        {exp.log.length > 0 && (
          <section className="block">
            <h2>Experiment log</h2>
            <p className="muted" style={{ marginTop: -6 }}>
              The first real conversation with the owner (21 Dec, evening) happened while the reconciliation feature was being built. {hiddenLog} development test
              runs and settings saves from that evening are left out here; they are all in data/experiment.json.
            </p>
            <details className="card mono">
              <summary style={{ cursor: "pointer" }}>Show {publicLog.length} entries (newest first)</summary>
              {publicLog.map((l, i) => (
                <div key={i}>
                  {fmtTime(l.at)} — {l.text}
                </div>
              ))}
            </details>
          </section>
        )}
        </details>
      </main>
      <footer>
        <div className="wrap">
          JimatProof · December 2026 · page computed {fmtTime(state.generatedAt)} · {state.writable ? "local mode" : "read-only public demo"}
        </div>
      </footer>
    </>
  );
}

function Step({ n, done, title, children }: { n: number; done: boolean; title: string; children: React.ReactNode }) {
  return (
    <div className={`step ${done ? "done" : ""}`}>
      <div className="num">{n}</div>
      <div className="card">
        <h3>{title}</h3>
        <div className="body">{children}</div>
      </div>
    </div>
  );
}

function Source({ r }: { r: StepResult<unknown> & { trace?: ToolCallTrace[] } }) {
  return (
    <div className="src">
      {r.source === "gemini" ? <span className="pill ai">Gemini · {r.model}</span> : <span className="pill warn">Template{r.source === "template-guard" ? " (number guard)" : ""}</span>}
      <span>{fmtTime(r.at)}</span>
      {r.fallbackReason && <span title={r.fallbackReason}>{r.fallbackReason}</span>}
      {r.rejected !== undefined && (
        <details>
          <summary style={{ cursor: "pointer" }}>Gemini&apos;s rejected draft</summary>
          <pre className="mono">{JSON.stringify(r.rejected, null, 2)}</pre>
        </details>
      )}
      {r.trace && r.trace.length > 0 && (
        <details>
          <summary style={{ cursor: "pointer" }}>{r.trace.length} tool call{r.trace.length === 1 ? "" : "s"}</summary>
          <pre className="mono">
            {r.trace
              .map((t) => {
                const err = (t.result as { error?: unknown } | null)?.error;
                // Gemini sometimes calls a tool name that does not exist; code refuses it and Gemini carries on.
                const made = typeof err === "string" && err.startsWith("unknown tool");
                return `${t.name}(${JSON.stringify(t.args)}) → ${made ? "refused by code: no tool has this name (Gemini made it up), so nothing ran" : JSON.stringify(t.result).slice(0, 400)}`;
              })
              .join("\n\n")}
          </pre>
        </details>
      )}
    </div>
  );
}

function BillLines({ tariff, monthKwh, flatSen }: { tariff: TariffId; monthKwh: number; flatSen?: number }) {
  const v = savingValue(tariff, monthKwh, 30, { flatSen });
  return (
    <pre>
      {[`Bill at ${monthKwh} kWh:`, ...v.billBefore.lines.map((l) => `  ${l.label}: ${rm(l.rm)}`), `  Total ${rm(v.billBefore.totalRm)}`, "", `Bill at ${v.monthKwhAfter} kWh (30 kWh less):`, ...v.billAfter.lines.map((l) => `  ${l.label}: ${rm(l.rm)}`), `  Total ${rm(v.billAfter.totalRm)}`, "", `Difference ${rm(v.savedRm)} = ${v.effectiveSenPerSavedKwh} sen per saved kWh${v.crossesBand ? " (crosses a band edge)" : ""}`].join("\n")}
    </pre>
  );
}

function Household({ state, busy, onSave }: { state: AppState; busy: string | null; onSave: (b: { monthKwh: number; monthKwhSource: string; tariff: string; flatSenPerKwh: number; notes: string; meterPayer: string }) => void }) {
  const h = state.experiment.household;
  const [flatSen, setFlatSen] = useState(String(h.flatSenPerKwh ?? 35));
  const [payer, setPayer] = useState<string>(h.meterPayer ?? "owner");
  const [monthKwh, setMonthKwh] = useState(String(h.monthKwh));
  const [src, setSrc] = useState(h.monthKwhSource);
  const [tariff, setTariff] = useState<string>(h.tariff);
  const [notes, setNotes] = useState(h.notes);
  return (
    <section className="block">
      <h2>Household (local mode only)</h2>
      <form
        className="card house"
        onSubmit={(e) => {
          e.preventDefault();
          onSave({ monthKwh: Number(monthKwh), monthKwhSource: src, tariff, flatSenPerKwh: Number(flatSen), notes, meterPayer: payer });
        }}
      >
        <div className="grid2">
          <label>
            kWh last month on the bill you pay
            <input value={monthKwh} onChange={(e) => setMonthKwh(e.target.value)} inputMode="numeric" />
          </label>
          <label>
            Tariff
            <select value={tariff} onChange={(e) => setTariff(e.target.value)}>
              <option value="seb-d">SEB Tariff D (Sarawak)</option>
              <option value="tnb-2025">TNB 2025 (Peninsular)</option>
              <option value="flat">Flat rate from the landlord (room sub-meter)</option>
            </select>
          </label>
        </div>
        {tariff === "flat" && (
          <label>
            Landlord&apos;s price, sen per kWh
            <input value={flatSen} onChange={(e) => setFlatSen(e.target.value)} inputMode="decimal" />
          </label>
        )}
        <label>
          Who pays for the metered appliance&apos;s electricity
          <select value={payer} onChange={(e) => setPayer(e.target.value)}>
            <option value="owner">The owner (on the bill above)</option>
            <option value="landlord">The landlord (house bill)</option>
          </select>
        </label>
        <label>
          Where the kWh figure comes from
          <input value={src} onChange={(e) => setSrc(e.target.value)} />
        </label>
        <label>
          Routine and limits the agent must respect
          <textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. I study in my room 2–6 pm; I sleep at 1 am and need the aircon to fall asleep." />
        </label>
        <div>
          <button className="btn primary" disabled={!!busy}>
            Save
          </button>
        </div>
      </form>
    </section>
  );
}

function ValidationPanel({ v, earlier }: { v: Validation; earlier: EarlierSummary | null }) {
  const sim = v.simulation;
  const metricWord = v.metric === "minutes" ? "minutes per use" : v.metric === "kwh" ? "kWh per use" : "average power";
  return (
    <>
      {earlier && (
        <div className="card" style={{ marginTop: 10 }}>
          <b>Does the checker cheat? All {earlier.days.total} days of this meter</b>{" "}
          <span className="muted">
            ({earlier.days.first} to {earlier.days.last}; readings before 19 Dec are kept private because they show when my housemates are home; only these results are published)
          </span>
          <p style={{ margin: "6px 0" }}>
            <b>
              Tested at {earlier.everyTime.week.tests} different moments when nothing had changed: {earlier.everyTime.week.falseSavings} were called a saving.
            </b>{" "}
            That is with a week or more on each side. The table shows how often a shorter or longer test of the daytime alone catches a cut.
          </p>
          {earlier.checker.power20 && earlier.checker.power10 && (
            <table className="t">
              <thead>
                <tr>
                  <th>Days of normal use (weeks rebuilt from {earlier.checker.power20.realDays} real days)</th>
                  <th className="r">Catches a 20% cut</th>
                  <th className="r">Catches a 10% cut</th>
                  <th className="r">False saving when nothing changed</th>
                </tr>
              </thead>
              <tbody>
                {earlier.checker.power20.points.map((p, i) => p.days >= 14 && (
                  <tr key={p.days}>
                    <td>{p.days}</td>
                    <td className="r">{p.catchesPct}%</td>
                    <td className="r">{earlier.checker.power10!.points[i]?.catchesPct ?? "—"}%</td>
                    <td className="r">{p.falseSavingPct}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="muted" style={{ margin: "6px 0 0" }}>
            {"JimatProof gives no verdict before two weeks: one before the change, one after. "}
            Each figure comes from 60 rebuilt weeks, so it can move by about 5 points. Over all {earlier.days.total} days: daytime {earlier.pace.sharePct.day}%, evening {earlier.pace.sharePct.evening}%, late night {earlier.pace.sharePct.night}% of its
            energy; the same power band ({earlier.signature.mostRunsW[0]}–{earlier.signature.mostRunsW[1]} W) and standby on every day.
          </p>
        </div>
      )}
      {/* On the few published days alone no test can reach a verdict, so this is only for a meter without a long record. */}
      {!earlier && (
      <details className="card" style={{ marginTop: 10 }} open>
        <summary style={{ cursor: earlier ? "pointer" : "default" }}><b>{earlier ? `Same tests on the ${v.days} published days only (fewer days, a rougher estimate)` : "Does the checker cheat?"}</b> <span className="muted">(method check on the real readings — not a saving)</span></summary>
        {v.power && (
          <>
            <p style={{ margin: "6px 0" }}>
              {v.power.daysNeeded !== null ? (
                <>
                  <b>
                    With {v.power.daysNeeded} days of normal use it catches a {v.power.cutPct}% cut{" "}
                    {Math.round((v.power.points.find((p) => p.days === v.power!.daysNeeded)?.rate ?? 0) * 100)}% of the time
                  </b>
                  , and calls a saving when nothing changed in {Math.round((v.power.points.find((p) => p.days === v.power!.daysNeeded)?.falseRate ?? 0) * 100)}% of
                  weeks.
                </>
              ) : (
                <b>Even with four weeks it would not reliably catch a {v.power.cutPct}% cut on this appliance.</b>
              )}{" "}
              <span className="muted">
                Uses that start in {v.windowLabel.toLowerCase()} (the planned change); weeks rebuilt {v.power.reps} times from the {v.power.realDays} real days, with a{" "}
                {v.power.cutPct}% cut injected into the second half.
              </span>
            </p>
            <table className="t">
              <thead>
                <tr>
                  <th>Days of data (rebuilt from {v.power.realDays} real days)</th>
                  <th className="r">Catches a {v.power.cutPct}% cut</th>
                  <th className="r">False saving when nothing changed</th>
                </tr>
              </thead>
              <tbody>
                {v.power.points.map((p) => (
                  <tr key={p.days}>
                    <td>{p.days}</td>
                    <td className="r">{Math.round(p.rate * 100)}%</td>
                    <td className="r">{Math.round(p.falseRate * 100)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
        <p style={{ margin: "10px 0 6px" }}>
          {v.note}
        </p>
        {v.placebo.length > 0 && (
          <>
            <table className="t">
              <thead>
                <tr>
                  <th>Cut injected into real uses</th>
                  <th className="r">Caught</th>
                </tr>
              </thead>
              <tbody>
                {v.detection.map((d) => (
                  <tr key={d.effectPct}>
                    <td>
                      {d.effectPct}% lower {metricWord}
                    </td>
                    <td className="r">
                      {d.detected} of {d.runs}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <details className="math">
              <summary>Every pretend change (nothing really changed)</summary>
              <table className="t">
                <thead>
                  <tr>
                    <th>Pretend change at</th>
                    <th className="r">Uses before / after</th>
                    <th className="r">Change</th>
                    <th className="r">Luck check (p)</th>
                    <th>Checker said</th>
                  </tr>
                </thead>
                <tbody>
                  {v.placebo.map((r) => (
                    <tr key={r.at}>
                      <td>{r.at}</td>
                      <td className="r">
                        {r.before} / {r.after}
                      </td>
                      <td className="r">{r.changePct === null ? "—" : `${r.changePct > 0 ? "+" : ""}${r.changePct}%`}</td>
                      <td className="r">{r.p ?? "—"}</td>
                      <td className={r.verdict === "verified" ? "bad-t" : "ok-t"}>{r.verdict === "verified" ? "✗ false saving" : "✓ no saving claimed"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="muted">Pretend changes share days, so these runs are not independent: a sanity check, not a formal error rate.</p>
            </details>
          </>
        )}
      </details>
      )}
      {sim && !earlier && (
        <div className="card sim" style={{ marginTop: 10 }}>
          <span className="simtag">SIMULATION — not a saving</span>
          <b>What a real change would look like</b>
          <p style={{ margin: "6px 0" }}>
            The real uses after {sim.at} were lowered by {sim.cutPct}% on purpose, then checked exactly as a real change would be. The checker said:{" "}
            <b className={sim.result.overall === "verified" ? "ok-t" : ""}>{VERDICT_TEXT[sim.result.overall]}</b>
            {sim.result.changePct !== null && ` (${sim.result.changePct}% ${sim.result.plan.metricLabel}`}
            {sim.result.test ? `; a ${Math.round(sim.result.test.p * 100)}% chance that luck alone looks like this)` : sim.result.changePct !== null ? ")" : ""}
          </p>
          <UseScatter result={sim.result} />
          <details className="math">
            <summary>Show the uses</summary>
            <table className="t">
              <thead>
                <tr>
                  <th>Use</th>
                  <th>Side</th>
                  <th className="r">Avg W</th>
                  <th className="r">Outside</th>
                  <th className="r">vs normal</th>
                </tr>
              </thead>
              <tbody>
                {sim.result.rows.map((u) => (
                  <tr key={u.id}>
                    <td>{fmtTime(new Date(u.start).toISOString()).replace(" MYT", "")}</td>
                    <td>{u.side === "after" ? "after (cut injected)" : "normal"}</td>
                    <td className="r">{Math.round(u.avgW)}</td>
                    <td className="r">{u.tempC === null ? "—" : `${u.tempC}°C`}</td>
                    <td className="r">{u.adjusted !== null && sim.result.weatherAdjusted ? `${Math.round(u.adjusted * 100)}%` : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </div>
      )}
    </>
  );
}
