"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { type Analysis, VERDICT_LABEL, type Verdict, analyse, checkAll, claimChange, claimInverter, claimNightOnly, fromTable, judgeChange, noteHour } from "@/lib/claims";
import { type Reading, parseReadingsCsv } from "@/lib/readings";
import { type DaySeries, series } from "@/lib/series";
import { detectRuns } from "@/lib/sessions";
import { TARIFF_LABEL, type TariffId, savingValue } from "@/lib/tariff";
import { powerCurve } from "@/lib/validate";
import { type EarlierSummary, onAllDays } from "@/lib/sample";
import { STEADY_SPREAD_PCT, powerBand } from "@/lib/mvUses";
import type { WeatherData } from "@/lib/weather";
import type { SwitchReport } from "@/lib/switchback";
import type { TryResult } from "@/lib/agent/tryAgent";
import AskAI from "./AskAI";
import SwitchCard from "./SwitchCard";
import { DayChart, DayStrip, STRIP_TICKS } from "./charts";

const rm = (v: number) => `RM${v.toFixed(2)}`;
const VERDICT_CLASS: Record<Verdict, string> = { true: "ok-t", likely: "ok-t", false: "bad-t", unlikely: "bad-t", not_proven: "muted", too_early: "muted" };

export default function TryIt({ sampleDays, earlier, switchTest, landlordRm, aiOn, run }: { sampleDays: string[]; earlier: EarlierSummary | null; switchTest: SwitchReport | null; landlordRm: [number, number] | null; aiOn: boolean; run: TryResult | null }) {
  const [readings, setReadings] = useState<Reading[] | null>(null);
  /** The published sample house: precomputed, use times rounded to the hour (no raw readings). */
  const [pre, setPre] = useState<{ analysis: Analysis; strips: DaySeries[] } | null>(null);
  const [weather, setWeather] = useState<WeatherData | null>(null);
  const [source, setSource] = useState("");
  const [isSample, setIsSample] = useState(false);
  /** A unit from the public dataset: an office in Bangkok, so Malaysian prices do not apply. */
  const [isPublic, setIsPublic] = useState(false);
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
    if (claim) setAskFirst(claim);
    loadSample(); // the box to type in must be there at once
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
      setIsPublic(false);
        setPowerWin("all");
        setSource(
          `Sample house: GridGuard 001 on the shared living-room air conditioner, Sibu, with Sibu weather. Judged on all of its days; the day chart shows ${sample.days[0]} to ${sample.days.at(-1)}. Computed from the private 10-second readings; use times are rounded to the hour.`,
        );
        return;
      }
      const parts = await Promise.all(sampleDays.map((d) => fetch(`/data/${d}`).then((r) => r.text())));
      const all = parts.flatMap((t) => parseReadingsCsv(t)).sort((a, b) => a.t - b.t);
      const w = (await fetch("/data/weather").then((r) => (r.ok ? r.json() : null))) as WeatherData | null;
      setReadings(all);
      setWeather(w);
      setIsSample(true);
      setIsPublic(false);
      setPowerWin("all");
      setSource(`Sample house: GridGuard 001 on the shared living-room air conditioner, Sibu (${sampleDays[0]} to ${sampleDays.at(-1)}), with Sibu weather`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  /** A unit from a public dataset, for visitors with no meter of their own. Judged like any file: on the days in it. */
  async function loadPublic(steady: boolean) {
    setBusy(true);
    setError(null);
    try {
      const [csv, w] = await Promise.all([
        fetch(`/samples/cu-bems-office-ac${steady ? "-steady" : ""}.csv`).then((r) => (r.ok ? r.text() : Promise.reject(new Error("The public sample is missing.")))),
        fetch("/samples/cu-bems-weather.json").then((r) => (r.ok ? r.json() : null)),
      ]);
      const rs = parseReadingsCsv(csv);
      setPre(null);
      setReadings(rs);
      setWeather(w as WeatherData | null);
      setIsSample(false);
      setIsPublic(true);
      setPowerWin("all");
      setChangeAt("");
      setSource(
        `Public sample: an air-conditioning unit in an office building in Bangkok that ${steady ? "draws a steady power" : "does not draw a steady power, so JimatProof will not judge a change on it"}. ${rs.length.toLocaleString()} readings over six weeks of 2018, with Bangkok weather. From the CU-BEMS dataset (Pipattanasomporn et al., 2020), CC BY 4.0. No change to it is on record.`,
      );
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
      setIsPublic(false);
      setPowerWin("all");
      setSource(`${f.name}: ${rs.length.toLocaleString()} readings (no weather; the "hotter" check needs it)`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const own: Analysis | null = useMemo(() => pre?.analysis ?? (readings ? analyse(readings, weather) : null), [pre, readings, weather]);
  // The sample house is judged on all of its days, so every figure here matches the main page; your own file on the days in it.
  const useAll = isSample && !!earlier && !!own;
  const a = useMemo(() => (own && useAll ? onAllDays(own, earlier) : own), [own, useAll, earlier]);
  const claims = useMemo(() => (!a ? [] : useAll ? [claimNightOnly(a), claimInverter(a), earlier!.record.hotter] : checkAll(a)), [a, useAll, earlier]);
  const power = useMemo(() => {
    if (!a) return null;
    if (!useAll) return powerCurve(a.uses, powerWin, "avgW");
    const row = earlier!.provable.find((x) => x.windowId === powerWin && x.metric === "avgW" && x.cutPct === 20);
    if (!row) return null;
    const points = ([14, 21, 28] as const).map((days) => ({ days, rate: (row[`catches${days}Pct`] ?? 0) / 100, falseRate: null }));
    return { cutPct: 20, reps: 60, realDays: earlier!.days.total, points, daysNeeded: points.find((p) => p.rate >= 0.8)?.days ?? null };
  }, [a, powerWin, useAll, earlier]);
  const strips = useMemo(() => pre?.strips ?? (readings && a ? series(readings, detectRuns(readings), a.days.map((d) => d.day)) : []), [pre, readings, a]);
  const pace = a?.pace ?? null;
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
    if (!Number.isFinite(t)) return null;
    // The sample house is judged on all of its days, from a ready-made table; your own file on the days in it.
    const ready = isSample && earlier ? fromTable(earlier.changes, t, earlier.days) : null;
    return ready ? noteHour(judgeChange(ready), ready, t) : claimChange(a, t);
  }, [a, changeAt, isSample, earlier]);
  // Only for the public unit that never draws a steady power. In your own file a real cut also widens the band, so there
  // the check is made on each side of the change instead (steadyEachSide).
  const band = useMemo(() => (a && isPublic ? powerBand(a.uses) : null), [a, isPublic]);
  const selSeries = strips.find((s) => s.day === sel) ?? strips.at(-1);

  return (
    <>
      <header className="top">
        <div className="wrap">
          <div className="brand">
            <b>JimatProof</b>
            <span>check something you were told</span>
          </div>
          <Link className="badge" href="/">
            ← Real saving, or luck?
          </Link>
        </div>
      </header>
      <main className="wrap">
        <div className="hero">
          <h1>What did someone tell you about an appliance?</h1>
          <p>
            {isSample || !a
              ? "Type it below. It is checked on real readings from one sample: the shared living-room air conditioner of a student house in Sibu, Malaysia. The answer is about that machine, not about your home."
              : "Type it below. It is checked on the readings you loaded."}
          </p>
        </div>
        {a ? <AskAI key={source} input={a} sample={isSample} aiOn={aiOn} run={isSample ? run : null} first={isSample ? askFirst : null} /> : <p className="muted">{error ? "" : "Loading the sample house…"}</p>}

        <section className="block">
          <h2>Use other readings</h2>
          <div className="card">
            <div className="btns" style={{ marginTop: 0 }}>
              <button className="btn" disabled={busy} onClick={loadSample}>
                {busy ? "Loading…" : "The sample house"}
              </button>
              <button className="btn" disabled={busy} onClick={() => loadPublic(true)}>
                An office air conditioner in Bangkok
              </button>
              <button className="btn" disabled={busy} onClick={() => loadPublic(false)}>
                One it refuses to judge
              </button>
              <label className="btn">
                My own meter file (CSV)
                <input type="file" accept=".csv,text/csv" hidden onChange={(e) => e.target.files?.[0] && loadFile(e.target.files[0])} />
              </label>
            </div>
            {source && <p className="muted" style={{ marginBottom: 0 }}>Now using: {source}</p>}
            {error && <p className="err">{error}</p>}
            <p className="muted" style={{ marginBottom: 0 }}>
              <b>A file from your own smart plug or meter</b> needs a time column and a power column in watts. It stays in your browser; only if you ask a question is a short summary sent, never the readings.
              <br />
              <b>No meter at home?</b> Then nobody can say what your gadget saves, and that includes the seller. Ask for power readings from the same appliance: a week before and a week after.
            </p>
          </div>
        </section>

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
              {!isPublic && <div>
                <b>What it costs</b>
                <span>
                  {isSample && landlordRm && tariff === "flat" ? `${rm(landlordRm[0])}–${rm(landlordRm[1])} a month on the bill of the landlord, who pays for it; ` : ""}
                  {cost ? `${rm(cost.savedRm)} a month` : "—"} on {TARIFF_LABEL[tariff]}
                  {tariff === "flat" ? ` at ${flatSen} sen/kWh${isSample && landlordRm ? ", the tenants' room rate" : ""}` : `, in a ${Math.round(Math.max(monthKwh, Number(houseKwh) || 300))} kWh/month household`}.
                </span>
              </div>}
            </div>

            {isPublic && band && band.spreadPct >= STEADY_SPREAD_PCT && (
              <div className="card refused">
                <b>JimatProof will not judge a change on this appliance.</b> It does not draw a steady power: most uses ran at {band.fromW.toLocaleString("en")} to {band.toW.toLocaleString("en")} W, a{" "}
                {band.spreadPct}% spread. On machines like that, a drop in power says little, so the answer to “did it save?” is “Not proven”.
              </div>
            )}

            {isSample && earlier && (
              <p className="muted" style={{ marginTop: -6 }}>
                Judged on all {earlier.days.total} days of this meter ({earlier.days.first} to {earlier.days.last}), like the main page. Readings before 19 Dec are kept private, because they show when my housemates are home, so the day-by-day
                chart below shows only the {a.days.length} published days.
              </p>
            )}

            {isSample && switchTest && <SwitchCard r={switchTest} />}

            <section className="block">
              <h2>Common claims, checked by code</h2>
              <div className="steps">
                {claims.map((c) => (
                  <div key={c.id} className="card">
                    <b>“{c.claim}”</b> <span className={`pill-v ${VERDICT_CLASS[c.verdict]}`}>{VERDICT_LABEL[c.verdict]}</span>
                    <p style={{ margin: "6px 0" }}>{c.evidence}</p>
                    <p className="muted" style={{ margin: 0 }}>Rule: {c.rule}</p>
                  </div>
                ))}
                <div className="card">
                  <b>“A change I made cut the power it draws.”</b>{" "}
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
                      Pick a time to compare every use after it with the uses before it{weather ? " at the same outdoor temperature" : ""}. {isSample
                        ? `The sample house has readings from ${earlier?.days.first ?? ""} to ${earlier?.days.last ?? ""}, and I changed nothing in that time, so a “True” here would be a false alarm. It is judged from 08:00 on the day you pick.`
                        : ""}
                    </p>
                  )}
                </div>
              </div>
            </section>

            {power && (
              <section className="block">
                <h2>How much data would it take to prove a saving?</h2>
                <div className="card">
                  <p style={{ marginTop: 0 }}>
                    {power.daysNeeded !== null ? (
                      <b>
                        With {power.daysNeeded} days of normal use, a {power.cutPct}% cut would be caught{" "}
                        {Math.round((power.points.find((p) => p.days === power.daysNeeded)?.rate ?? 0) * 100)}% of the time.
                      </b>
                    ) : (
                      <b>Even {power.points.at(-1)!.days} days would not reliably show a {power.cutPct}% cut on this appliance.</b>
                    )}{" "}
                    <span className="muted">Weeks rebuilt {power.reps} times from the {power.realDays} real days{isSample ? " of this meter" : " in this file"}; half of them before the change and half after, so two weeks is the shortest test.</span>
                  </p>
                  <p style={{ margin: "0 0 8px" }}>
                    Uses in:{" "}
                    <select value={powerWin} onChange={(e) => setPowerWin(e.target.value)}>
                      <option value="all">the whole day</option>
                      <option value="day">daytime 08:00–18:00</option>
                      <option value="evening">evening 18:00–23:00</option>
                      <option value="night">late night 23:00–08:00</option>
                    </select>{" "}
                  </p>
                  <table className="t">
                    <thead>
                      <tr>
                        <th>Days of data (rebuilt from {power.realDays} real days)</th>
                        <th className="r">Catches a {power.cutPct}% cut</th>
                        {power.points[0].falseRate !== null && <th className="r">False saving when nothing changed</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {power.points.map((p) => (
                        <tr key={p.days}>
                          <td>{p.days}</td>
                          <td className="r">{Math.round(p.rate * 100)}%</td>
                          {p.falseRate !== null && <td className="r">{Math.round(p.falseRate * 100)}%</td>}
                        </tr>
                      ))}
                    </tbody>
                  </table>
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

            {!isPublic && <section className="block">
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
            </section>}
          </>
        )}
      </main>
      <footer>
        <div className="wrap">JimatProof · the checks run in your browser · the AI reads, chooses and explains; code computes and decides</div>
      </footer>
    </>
  );
}
