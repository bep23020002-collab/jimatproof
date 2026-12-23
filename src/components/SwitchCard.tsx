import type { SwitchReport } from "@/lib/switchback";

const TITLE = {
  seen: "Seen. The meter could tell the two settings apart.",
  not_seen: "Not seen. The meter could not tell the two settings apart.",
  not_enough: "Not enough data. Too many blocks were lost.",
} as const;

/** One real change, made with the remote control: the result of the switchback test, whatever it was. */
export default function SwitchCard({ r }: { r: SwitchReport }) {
  const { plan, result, blocks } = r;
  const top = Math.max(1, ...blocks.map((b) => b.watts ?? 0));
  const temp = (s: "low" | "high") => (s === "low" ? plan.lowC : plan.highC);
  return (
    <section className="block">
      <h2>One real change, made on purpose</h2>
      <div className="card">
        <p style={{ marginTop: 0 }}>
          <b>{TITLE[result.verdict]}</b>{" "}
          <span className="muted">
            A short controlled test, outside the one-week rule. It speaks for this one air conditioner on these {(plan.preRunMin + blocks.length * plan.blockMin) / 60} hours only.
          </span>
        </p>
        <p>
          In {r.month} the set temperature was switched between {plan.lowC} °C and {plan.highC} °C with the remote, in an order drawn at random beforehand. Each bar is the average power over the last {plan.blockMin - plan.washoutMin} minutes of a{" "}
          {plan.blockMin}-minute block.
        </p>
        <div className="switch" role="img" aria-label={blocks.map((b, i) => `Block ${i + 1}, ${temp(b.setting)} degrees: ${b.watts === null ? "left out" : `${b.watts} watts`}`).join("; ")}>
          {blocks.map((b, i) => (
            <div key={i} className={b.setting}>
              <span>{b.watts === null ? "left out" : `${b.watts} W`}</span>
              <i style={{ height: `${Math.round(((b.watts ?? 0) / top) * 100)}%` }} />
              <small>{temp(b.setting)} °C</small>
            </div>
          ))}
        </div>
        {result.lowW !== null && result.highW !== null && result.p !== null && (
          <p>
            On average {result.lowW} W at {plan.lowC} °C and {result.highW} W at {plan.highC} °C: {Math.abs(result.dropPct ?? 0)}% {(result.dropPct ?? 0) >= 0 ? "less" : "more"} at the warmer setting. Of the {result.orders} possible
            orders, {Math.round(result.p * 100)}% would have shown a difference at least this large by luck.
          </p>
        )}
        <p className="muted" style={{ marginBottom: 0 }}>
          This is not a saving. After a switch the room lives on stored cold for a while, so a short test makes the difference look bigger than it would be over days. “Seen” needs at least {plan.minDropPct}% less, and fewer than {plan.alpha * 100}%
          of the possible orders doing as well. The plan was committed before the first block ({r.planCommit}).
          {blocks.some((b) => b.why) ? ` Left out: ${blocks.map((b, i) => (b.why ? `block ${i + 1} (${b.why})` : "")).filter(Boolean).join(", ")}.` : ""}
        </p>
      </div>
    </section>
  );
}
