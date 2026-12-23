"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { type Analysis, VERDICT_LABEL, type Verdict, analyse, checkAll, claimChange } from "@/lib/claims";
import { type Reading, parseReadingsCsv } from "@/lib/readings";
import { type DaySeries, series } from "@/lib/series";
import { detectRuns } from "@/lib/sessions";
import { TARIFF_LABEL, type TariffId, savingValue } from "@/lib/tariff";
import { powerCurve } from "@/lib/validate";
import type { EarlierSummary } from "@/lib/earlier";
import type { WeatherData } from "@/lib/weather";
import AskAI from "./AskAI";
import { DayChart, DayStrip, STRIP_TICKS } from "./charts";

const rm = (v: number) => `RM${v.toFixed(2)}`;
const VERDICT_CLASS: Record<Verdict, string> = { true: "ok-t", likely: "ok-t", false: "bad-t", unlikely: "bad-t", not_proven: "muted" };

export default function TryIt({ sampleDays, earlier }: { sampleDays: string[]; earlier: EarlierSummary | null }) {
  const [readings, setReadings] = useState<Reading[] | null>(null);
  /** The published sample house: precomputed, use times rounded to the hour (no raw readings). */
  const [pre, setPre] = useState<{ analysis: Analysis; strips: DaySeries[] } | null>(null);
  const [weather, setWeather] = useState<WeatherData | null>(null);
  const [source, setSource] = useState("");
  const [isSample, setIsSample] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tariff, setTariff] = useState<TariffId>("flat");
  const [flatSen, setFlatSen] = useState("35");
  const [houseKwh, setHouseKwh] = useState("300");
  const [changeAt, setChangeAt] = useState("");
  const [sel, setSel] = useState<string | null>(null);
  const [powerWin, setPowerWin] = useState("all");

  /** A claim passed in the address (/try?claim=…) is asked about the sample house straight away. */
  const [askFirst, setAskFirst] = useState<string | null>(null);

  useEffect(() => {
    const claim = new URLSearchParams(window.location.search).get("claim")?.trim().slice(0, 300);
    if (!claim) return;
    setAskFirst(claim);
    loadSample();
    // Once, on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function loadSample() {
    setBusy(true);
    setError(null);
    try {
      const w0 = (await fetch("/data/weather").then((r) => (r.ok ? r.json() : null))) as WeatherData | null;
      const sres = await fetch("/data/sample");
      if (sres.ok) {
        const sample = (await sres.json()) as { days: string[]; analysis: Analysis; strips: DaySeries[] };
        setPre({ analysis: sample.analysis, strips: sample.strips });
        setReadings(null);
        setWeather(w0);
        setIsSample(true);
        setPowerWin("day");
        setSource(
          `Sample house: GridGuard 001 on the shared living-room air conditioner, Sibu (${sample.days[0]} to ${sample.days.at(-1)}), with Sibu weather. Precomputed from the private 10-second readings; use times are rounded to the hour.`,
        );
        return;
      }
      const parts = await Promise.all(sampleDays.map((d) => fetch(`/data/${d}`).then((r) => r.text())));
      const all = parts.flatMap((t) => parseReadingsCsv(t)).sort((a, b) => a.t - b.t);
      const w = (await fetch("/data/weather").then((r) => (r.ok ? r.json() : null))) as WeatherData | null;
      setReadings(all);
      setWeather(w);
      setIsSample(true);
      setPowerWin("day");
      setSource(`Sample house: GridGuard 001 on the shared living-room air conditioner, Sibu (${sampleDays[0]} to ${sampleDays.at(-1)}), with Sibu weather`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function loadFile(f: File) {
    setBusy(true);
    setError(null);
    try {
      if (f.size > 25_000_000) throw new Error("Please use a file under 25 MB.");
      const rs = parseReadingsCsv(await f.text());
      if (rs.length < 100) throw new Error("Found fewer than 100 readings. The CSV needs a timestamp column and a watts column (active_power, watts or power_w).");
      setPre(null);
      setReadings(rs);
      setWeather(null);
      setIsSample(false);
      setPowerWin("all");
      setSource(`${f.name}: ${rs.length.toLocaleString()} readings (no weather; the "hotter" check needs it)`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const a: Analysis | null = useMemo(() => pre?.analysis ?? (readings ? analyse(readings, weather) : null), [pre, readings, weather]);
  const claims = useMemo(() => (a ? checkAll(a) : []), [a]);
  const power = useMemo(() => (a ? powerCurve(a.uses, powerWin, "avgW") : null), [a, powerWin]);
  const strips = useMemo(() => pre?.strips ?? (readings && a ? series(readings, detectRuns(readings), a.days.map((d) => d.day)) : []), [pre, readings, a]);
  // For the sample house, pace and cost use all of the meter's days (the main page's basis).
  const useAll = isSample && !!earlier && !!a;
  const pace = a
    ? useAll
      ? {
          perDay: earlier!.pace.kwhPerDay,
          sharePct: earlier!.pace.sharePct,
          parts: a.pace.parts.map((p) => ({ ...p, kwhPerDay: earlier!.averages[p.id]?.applianceKwh ?? p.kwhPerDay, days: earlier!.averages[p.id]?.days ?? p.days })),
        }
      : a.pace
    : null;
  const monthKwh = pace ? pace.perDay * 30 : 0;
  const cost = useMemo(() => {
    if (!a) return null;
    if (tariff === "flat") return savingValue("flat", monthKwh, monthKwh, { flatSen: Number(flatSen) || 35 });
    const house = Math.max(monthKwh, Number(houseKwh) || 300);
    return savingValue(tariff, house, monthKwh);
  }, [a, tariff, flatSen, houseKwh, monthKwh]);
  const change = useMemo(() => {
    if (!a || !changeAt) return null;
    const t = Date.parse(`${changeAt}:00+08:00`);
    return Number.isFinite(t) ? claimChange(a, t) : null;
  }, [a, changeAt]);
  const selSeries = strips.find((s) => s.day === sel) ?? strips.at(-1);

  return (
    <>
      <header className="top">
        <div className="wrap">
          <div className="brand">
            <b>JimatProof</b>
            <span>try it on your own meter data</span>
          </div>
          <Link className="badge" href="/">
            ← Real saving, or luck?
          </Link>
        </div>
      </header>
      <main className="wrap">
        <div className="hero">
          <h1>Check what people say about an appliance — with its meter.</h1>
          <p>
            Load the sample house or drop in any CSV with a <code>timestamp</code> column and a watts column (GridGuard, Shelly, Tuya and most smart-plug
            exports). The checks run in your browser with the same tested code as the main page. Only if you ask Gemini is a short summary sent to the server
            (never the raw readings).
          </p>
        </div>
        <div className="card">
          <div className="btns" style={{ marginTop: 0 }}>
            <button className="btn primary" disabled={busy} onClick={loadSample}>
              {busy ? "Loading…" : "Load the sample house (real readings)"}
            </button>
            <label className="btn">
              Use my own CSV
              <input type="file" accept=".csv,text/csv" hidden onChange={(e) => e.target.files?.[0] && loadFile(e.target.files[0])} />
            </label>
          </div>
          {source && <p className="muted" style={{ marginBottom: 0 }}>{source}</p>}
          {error && <p className="err">{error}</p>}
        </div>

        {a && (
          <>
            <div className="summary">
              <div>
                <b>The appliance</b>
                <span>
                  About {a.signature.stepW} W while running (most runs {a.signature.stepP10W}–{a.signature.stepP90W} W), {a.signature.sessionCount} uses over{" "}
                  {a.signature.days} days.
                </span>
              </div>
              <div>
                <b>Its pace</b>
                <span>
                  {pace!.perDay} kWh a day ≈ {Math.round(monthKwh)} kWh a month: daytime {pace!.sharePct.day}%, evening {pace!.sharePct.evening}%, late night{" "}
                  {pace!.sharePct.night}%{useAll ? ` (all ${earlier!.days.total} days of this meter)` : ""}.
                </span>
              </div>
              <div>
                <b>What it costs</b>
                <span>
                  {cost ? `${rm(cost.savedRm)} a month` : "—"} on {TARIFF_LABEL[tariff]}
                  {tariff === "flat" ? ` at ${flatSen} sen/kWh` : `, in a ${Math.round(Math.max(monthKwh, Number(houseKwh) || 300))} kWh/month household`}.
                </span>
              </div>
            </div>

            {isSample && earlier && (
              <p className="muted" style={{ marginTop: -6 }}>
                Pace and cost use all {earlier.days.total} days of this meter ({earlier.days.first} to {earlier.days.last}; earlier readings are private, only these totals
                are published), the same as the main page. The power band and the checks below use the {a.days.length} published days in the sample file.
              </p>
            )}

            <AskAI input={a} sample={isSample} first={isSample ? askFirst : null} />

            <section className="block">
              <h2>Common claims, checked by code</h2>
              {isSample && earlier && (
                <p className="muted" style={{ marginTop: 0 }}>
                  These use the {a.days.length} published days. Across all {earlier.days.total} days of this meter: daytime {earlier.pace.sharePct.day}%, evening{" "}
                  {earlier.pace.sharePct.evening}%, late night {earlier.pace.sharePct.night}% of its energy —{" "}
                  {earlier.claims.map((c) => `“${c.claim}” ${VERDICT_LABEL[c.verdict]}`).join("; ")}.
                </p>
              )}
              <div className="steps">
                {claims.map((c) => (
                  <div key={c.id} className="card">
                    <b>“{c.claim}”</b> <span className={`pill-v ${VERDICT_CLASS[c.verdict]}`}>{VERDICT_LABEL[c.verdict]}</span>
                    <p style={{ margin: "6px 0" }}>{c.evidence}</p>
                    <p className="muted" style={{ margin: 0 }}>Rule: {c.rule}</p>
                  </div>
                ))}
                <div className="card">
                  <b>“A change I made cut its energy use.”</b>{" "}
                  {change && <span className={`pill-v ${VERDICT_CLASS[change.verdict]}`}>{VERDICT_LABEL[change.verdict]}</span>}
                  <p style={{ margin: "6px 0" }}>
                    When did you make the change?{" "}
                    <input type="datetime-local" value={changeAt} onChange={(e) => setChangeAt(e.target.value)} />{" "}
                    <span className="muted">(local time, UTC+8)</span>
                  </p>
                  {change ? (
                    <>
                      <p style={{ margin: "6px 0" }}>{change.evidence}</p>
                      <p className="muted" style={{ margin: 0 }}>Rule: {change.rule}</p>
                    </>
                  ) : (
                    <p className="muted" style={{ margin: 0 }}>
                      Pick a time to compare every use after it with the uses before it{weather ? " at the same outdoor temperature" : ""}. On the sample house no
                      change was made, so this should not say “True” — try it.
                    </p>
                  )}
                </div>
              </div>
            </section>

            {power && (
              <section className="block">
                <h2>How much data would it take to prove a saving?</h2>
                <div className="card">
                  {isSample && earlier?.checker.power20 && powerWin === "day" && (
                    <p style={{ marginTop: 0 }}>
                      <b>
                        On all {earlier.days.total} days of this meter, a 20% cut in daytime use needs about{" "}
                        {earlier.checker.power20.points.find((x) => x.catchesPct >= 80)?.days ?? "more than 21"} days of normal use to be caught reliably.
                      </b>{" "}
                      <span className="muted">The table below uses only the {power.realDays} days in this file, so it is a rougher estimate.</span>
                    </p>
                  )}
                  <p style={{ marginTop: 0 }}>
                    {power.daysNeeded !== null ? (
                      <b>
                        With {power.daysNeeded} days of normal use, a {power.cutPct}% cut would be caught{" "}
                        {Math.round((power.points.find((p) => p.days === power.daysNeeded)?.rate ?? 0) * 100)}% of the time.
                      </b>
                    ) : (
                      <b>Even 10 days would not reliably show a {power.cutPct}% cut on this appliance.</b>
                    )}{" "}
                    <span className="muted">Weeks rebuilt {power.reps} times from the {power.realDays} real days in this file.</span>
                  </p>
                  <p style={{ margin: "0 0 8px" }}>
                    Uses in:{" "}
                    <select value={powerWin} onChange={(e) => setPowerWin(e.target.value)}>
                      <option value="all">the whole day</option>
                      <option value="day">daytime 08:00–18:00</option>
                      <option value="evening">evening 18:00–23:00</option>
                      <option value="night">late night 23:00–08:00</option>
                    </select>{" "}
                    {isSample && powerWin === "day" && <span className="muted">(the window of the change planned on the main page, so the numbers match it)</span>}
                  </p>
                  <table className="t">
                    <thead>
                      <tr>
                        <th>Days of data (rebuilt from {power.realDays} real days)</th>
                        <th className="r">Catches a {power.cutPct}% cut</th>
                        <th className="r">False saving when nothing changed</th>
                      </tr>
                    </thead>
                    <tbody>
                      {power.points.map((p) => (
                        <tr key={p.days}>
                          <td>{p.days}</td>
                          <td className="r">{Math.round(p.rate * 100)}%</td>
                          <td className="r">{Math.round(p.falseRate * 100)}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {isSample && earlier?.checker.power20 && (
                    <p className="muted" style={{ marginBottom: 0 }}>
                      On all {earlier.days.total} days of this meter ({earlier.days.first} to {earlier.days.last}; earlier readings are kept private, only results
                      are published), daytime uses: a 20% cut is caught{" "}
                      {earlier.checker.power20.points.map((x) => `${x.catchesPct}% of the time with ${x.days} days`).join(", ")}; no false saving in{" "}
                      {earlier.checker.pretendChanges} pretend changes. The sample file has only {power.realDays} days, so its table is a rougher estimate.
                    </p>
                  )}
                </div>
              </section>
            )}

            <section className="block">
              <h2>Day by day (08:00 → 08:00)</h2>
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
                  {strips.map((s) => {
                    const d = a.days.find((x) => x.day === s.day)!;
                    return (
                      <button key={s.day} className={`strip ${selSeries?.day === s.day ? "sel" : ""}`} onClick={() => setSel(s.day)}>
                        <span className="d">{s.day}</span>
                        <DayStrip s={s} phase="before" />
                        <span className="n">
                          {d.windows.all.applianceKwh.toFixed(2)} kWh · {d.windows.all.onHours.toFixed(1)} h
                        </span>
                      </button>
                    );
                  })}
                </div>
                {selSeries && (
                  <div style={{ marginTop: 14 }}>
                    <div className="muted" style={{ fontSize: 13, marginBottom: 4 }}>
                      {selSeries.day} — {pre ? "average power each hour" : "power every 2 minutes"}
                    </div>
                    <DayChart s={selSeries} />
                  </div>
                )}
              </div>
            </section>

            <section className="block">
              <h2>Price it</h2>
              <form className="card house" onSubmit={(e) => e.preventDefault()}>
                <div className="grid2">
                  <label>
                    Tariff
                    <select value={tariff} onChange={(e) => setTariff(e.target.value as TariffId)}>
                      <option value="flat">Flat rate (room sub-meter)</option>
                      <option value="seb-d">SEB Tariff D (Sarawak)</option>
                      <option value="tnb-2025">TNB 2025 (Peninsular)</option>
                    </select>
                  </label>
                  {tariff === "flat" ? (
                    <label>
                      Price, sen per kWh
                      <input value={flatSen} onChange={(e) => setFlatSen(e.target.value)} inputMode="decimal" />
                    </label>
                  ) : (
                    <label>
                      Whole household, kWh per month (from the bill)
                      <input value={houseKwh} onChange={(e) => setHouseKwh(e.target.value)} inputMode="numeric" />
                    </label>
                  )}
                </div>
                {cost && (
                  <pre className="mono">
                    {`This appliance: ${pace!.parts.map((p) => `${p.label} ${p.kwhPerDay} kWh/day (${p.days} day${p.days === 1 ? "" : "s"})`).join(" + ")}
= ${pace!.perDay} kWh/day × 30 = ${monthKwh.toFixed(1)} kWh/month
Bill with it: ${rm(cost.billBefore.totalRm)}   Bill without it: ${rm(cost.billAfter.totalRm)}   It costs: ${rm(cost.savedRm)} a month${cost.crossesBand ? "  (it pushes the SEB bill into a higher band)" : ""}`}
                  </pre>
                )}
              </form>
            </section>
          </>
        )}
      </main>
      <footer>
        <div className="wrap">JimatProof · the checks run in your browser · Gemini only words and picks checks; code decides every verdict and number</div>
      </footer>
    </>
  );
}
