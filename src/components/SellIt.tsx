"use client";

// The front page game: be the seller of a plug that does nothing. Every number is a real comparison of 3 days with the
// 3 days before, with no change on record (data/seller-game.json, scripts/seller-game.ts); only the plug, the customer
// and the price are made up. The stamp is what JimatProof's own rules answer on 6 days: too early to tell.

import { useEffect, useRef, useState } from "react";
import { VERDICT_LABEL } from "@/lib/claims";

export interface SellerGame {
  /** How much less the total was, in whole percent; minus means more. Sorted by size, no dates. */
  threeDays: number[];
}

/** What the customer pays for: the same 10% that counts as a saving everywhere else on this site. */
const BUYS = 10;
const PRICE = 200;
const LESSON = "3 days prove nothing. Your number was real, and a seller can do this to you.";

const say = (p: number) => `${Math.abs(p)}% ${p < 0 ? "more" : "less"}`;
const shuffle = <T,>(xs: T[]): T[] => {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

export default function SellIt({ game }: { game: SellerGame }) {
  // It opens on the worst number, which nobody would buy, so there is something to fix.
  const opening = game.threeDays[0];
  const [now, setNow] = useState(opening);
  const [hidden, setHidden] = useState<number[]>([]);
  const [rolling, setRolling] = useState<number | null>(null);
  const [stage, setStage] = useState<"pick" | "no" | "sold" | "stamped">("pick");
  const deck = useRef<number[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const next = useRef<HTMLAnchorElement>(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (stage === "stamped") next.current?.focus({ preventScroll: true });
  }, [stage]);

  const busy = rolling !== null || stage === "sold";
  function pick() {
    if (busy) return;
    if (!deck.current.length) {
      const rest = [...game.threeDays];
      rest.splice(rest.indexOf(now), 1);
      deck.current = shuffle(rest);
    }
    const got = deck.current.pop()!;
    setHidden((h) => [...h, now]);
    setStage("pick");
    const land = () => {
      setRolling(null);
      setNow(got);
    };
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return land();
    const faces = shuffle(game.threeDays).slice(0, 7);
    const step = (k: number) => {
      if (k === faces.length) return land();
      setRolling(faces[k]);
      timer.current = setTimeout(() => step(k + 1), 45 + k * 14);
    };
    step(0);
  }
  function sell() {
    if (busy) return;
    if (now < BUYS) return setStage("no");
    setStage("sold");
    timer.current = setTimeout(() => setStage("stamped"), 1100);
  }
  function again() {
    deck.current = [];
    setNow(opening);
    setHidden([]);
    setStage("pick");
  }

  const sold = stage === "sold" || stage === "stamped";
  const shown = rolling ?? now;
  const customer = rolling !== null ? "…" : sold ? `${say(now)}? I’ll take it!` : stage === "no" ? (now < 0 ? "More? No thanks." : `Only ${now}%? No thanks.`) : "Does it save power?";
  const face = rolling !== null ? "🤔" : stage === "stamped" ? "😳" : sold ? "🤩" : stage === "no" ? "🙄" : now >= BUYS ? "😮" : now < 0 ? "😕" : "😐";
  const picks = `${hidden.length} ${hidden.length === 1 ? "pick" : "picks"}`;

  return (
    <section className="sell card" aria-label="Game: sell a plug that does nothing">
      <div className="customer" aria-hidden="true">
        <span className="face" key={face}>
          {face}
        </span>
        <p className="bubble">{customer}</p>
      </div>
      <p className={`num ${rolling !== null ? "roll" : shown >= BUYS ? "ok-t" : shown < 0 ? "bad-t" : ""}`} aria-hidden={rolling !== null}>
        {say(shown)}
      </p>
      {sold ? (
        <p className="per cash">
          Sold for RM{PRICE} after {picks}!
        </p>
      ) : (
        <p className="per">electricity than the 3 days before</p>
      )}
      <div className="slot">
        {!sold && (
          <div className="two-btns">
            <button className="btn big" onClick={pick} aria-disabled={busy}>
              Pick other days
            </button>
            <button className="btn primary big" onClick={sell} aria-disabled={busy}>
              Sell it
            </button>
          </div>
        )}
        {stage === "stamped" && (
          <p className="stamp">
            <small>JimatProof</small>
            {VERDICT_LABEL.too_early}
          </p>
        )}
      </div>
      {hidden.length > 0 && (
        <p className="bin">
          <span>{stage === "stamped" ? "You never showed them:" : "Hidden:"}</span>
          {hidden.map((p, k) => (
            <s key={k}>{say(p)}</s>
          ))}
        </p>
      )}
      {stage === "stamped" && (
        <>
          <p className="lesson">{LESSON}</p>
          <div className="two-btns">
            <a ref={next} className="btn primary big" href="#claim">
              Check a claim
            </a>
            <button className="btn big" onClick={again}>
              Play again
            </button>
          </div>
        </>
      )}
      <p className="sr" role="status">
        {rolling !== null
          ? ""
          : stage === "stamped"
            ? `JimatProof says: ${VERDICT_LABEL.too_early}. ${LESSON}`
            : sold
              ? `Sold for ${PRICE} ringgit after ${picks}.`
              : stage === "no"
                ? `Customer: ${customer}`
                : hidden.length
                  ? `${say(now)} electricity.`
                  : ""}
      </p>
    </section>
  );
}
