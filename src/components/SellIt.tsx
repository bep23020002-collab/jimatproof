"use client";

// The front page game: be the seller of a plug that does nothing. Every number is a real comparison of 3 days with the
// 3 days before, with no change on record (data/seller-game.json, scripts/seller-game.ts); only the plug, the customer,
// her room and the price are made up. The stamp is what JimatProof's own rules answer on 6 days: too early to tell.

import { type ReactNode, useEffect, useRef, useState } from "react";
import { VERDICT_LABEL } from "@/lib/claims";
import Room, { pose } from "./Room";

export interface SellerGame {
  /** How much less the total was, in whole percent; minus means more. Sorted by size, no dates. */
  threeDays: number[];
}

/** What the customer pays for: the same 10% that counts as a saving everywhere else on this site. */
const BUYS = 10;
const PRICE = 200;
const LESSON = "3 days prove nothing. Your number was real, and a seller can do this to you.";
/** Milliseconds: the number rolls, the sale is held, the stamp plays. */
const ROLL = 800;
const HOLD = 1100;
const STAMP = 1700;

const say = (p: number) => `${Math.abs(p)}% ${p < 0 ? "more" : "less"}`;
const shuffle = <T,>(xs: T[]): T[] => {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
const still = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Moves the number and everything in the room that follows it from the old value to the new one, and never past it. */
function useRoll(root: React.RefObject<HTMLElement | null>, opening: number, onLand: () => void) {
  const at = useRef(opening);
  const frame = useRef(0);
  const land = useRef(onLand);
  land.current = onLand;
  const show = (v: number) => {
    at.current = v;
    for (const [name, css] of Object.entries(pose(v)))
      root.current?.querySelectorAll<SVGElement | HTMLElement>(`[data-p="${name}"]`).forEach((el) => {
        for (const [k, x] of Object.entries(css)) el.style.setProperty(k, String(x));
      });
    // The meter turns as fast as the electricity used.
    root.current?.querySelector(".spin")?.getAnimations?.().forEach((a) => (a.playbackRate = (100 - v) / 100));
  };
  const stop = () => cancelAnimationFrame(frame.current);
  useEffect(() => stop, []);
  return {
    jump(to: number) {
      stop();
      show(to);
      land.current();
    },
    roll(to: number) {
      stop();
      const from = at.current;
      const t0 = performance.now();
      const step = (now: number) => {
        const t = Math.min(1, Math.max(0, (now - t0) / ROLL));
        if (t === 1) {
          show(to);
          return land.current();
        }
        show(from + (to - from) * (1 - (1 - t) ** 3.4));
        frame.current = requestAnimationFrame(step);
      };
      frame.current = requestAnimationFrame(step);
    },
  };
}

export default function SellIt({ game, children }: { game: SellerGame; children?: ReactNode }) {
  // It opens on the worst number, which nobody would buy, so there is something to fix.
  const opening = game.threeDays[0];
  const [now, setNow] = useState(opening);
  const [hidden, setHidden] = useState<number[]>([]);
  const [rolling, setRolling] = useState(false);
  const [stage, setStage] = useState<"pick" | "no" | "sold" | "stamped">("pick");
  const [refused, setRefused] = useState(0);
  // The stamp has landed and the way on is open. A tap or a key during the sale jumps there.
  const [done, setDone] = useState<false | "played" | "skipped">(false);
  const [away, setAway] = useState(false);
  const root = useRef<HTMLElement>(null);
  const deck = useRef<number[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const next = useRef<HTMLAnchorElement>(null);
  const restart = useRef(false);
  const soldAt = useRef(0);
  const reel = useRoll(root, opening, () => setRolling(false));

  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (done) {
      next.current?.focus({ preventScroll: true });
      // On a short screen, or after many picks, the way on is just below the edge. Nothing moves when it already shows.
      next.current?.scrollIntoView({ block: "nearest", behavior: still() ? "auto" : "smooth" });
    } else if (restart.current) root.current?.querySelector<HTMLButtonElement>(".two-btns button")?.focus({ preventScroll: true });
    restart.current = false;
  }, [done]);
  // Nothing keeps moving in a room nobody is looking at.
  useEffect(() => {
    const eye = new IntersectionObserver(([e]) => setAway(!e.isIntersecting));
    if (root.current) eye.observe(root.current);
    return () => eye.disconnect();
  }, []);

  const sold = stage === "sold" || stage === "stamped";
  function pick() {
    if (sold) return;
    if (!deck.current.length) {
      const rest = [...game.threeDays];
      rest.splice(rest.indexOf(now), 1);
      deck.current = shuffle(rest);
    }
    const got = deck.current.pop()!;
    setHidden((h) => [...h, now]);
    setNow(got);
    setStage("pick");
    if (still()) return reel.jump(got);
    setRolling(true);
    reel.roll(got);
  }
  function stamp() {
    setStage("stamped");
    timer.current = setTimeout(() => setDone("played"), still() ? 0 : STAMP);
  }
  function sell() {
    if (sold) return;
    if (rolling) reel.jump(now);
    if (now < BUYS) {
      setRefused((k) => k + 1);
      return setStage("no");
    }
    setStage("sold");
    soldAt.current = performance.now();
    timer.current = setTimeout(stamp, HOLD);
  }
  function skip() {
    // A double tap on "Sell it" is not a wish to skip.
    if (!sold || done || performance.now() - soldAt.current < 500) return;
    clearTimeout(timer.current);
    setStage("stamped");
    setDone("skipped");
  }
  function again(e: React.MouseEvent) {
    e.stopPropagation();
    clearTimeout(timer.current);
    deck.current = [];
    setNow(opening);
    setHidden([]);
    setStage("pick");
    setDone(false);
    restart.current = true;
    if (still()) return reel.jump(opening);
    setRolling(true);
    reel.roll(opening);
  }
  useEffect(() => {
    if (!sold || done) return;
    const key = (e: KeyboardEvent) => {
      if (e.repeat || !["Enter", " ", "Escape"].includes(e.key)) return;
      e.preventDefault();
      skip();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  const customer = rolling ? "…" : sold ? `${say(now)}? I’ll take it!` : stage === "no" ? (now < 0 ? "More? No thanks." : `Only ${now}%? No thanks.`) : "Does it save power?";
  const mood = rolling ? "look" : stage === "stamped" ? "shock" : sold ? "joy" : stage === "no" ? "no" : now >= BUYS ? "hope" : now < 0 ? "worry" : "flat";
  const picks = `${hidden.length} ${hidden.length === 1 ? "pick" : "picks"}`;
  const start = pose(opening);
  const wheel = (name: string) => (
    <span className="wheel">
      <i data-p={name} style={start[name]} />
    </span>
  );

  return (
    <section ref={root} className="sell" aria-label="Game: sell a plug that does nothing. The numbers are from one air conditioner." data-stage={stage} data-mood={mood} data-done={done || undefined} data-away={away || undefined} onClick={skip}>
      {children}
      <div className="scene">
        <div className="quake">
          <Room opening={opening} n={hidden.length} cash={sold} refused={refused} />
          <p className="bubble" aria-hidden="true" key={customer}>
            {customer}
          </p>
          {stage === "stamped" && (
            <div className="hero">
              <p className="stamp">
                <small>JimatProof</small>
                {VERDICT_LABEL.too_early}
              </p>
              <Stamper />
            </div>
          )}
        </div>
      </div>
      <div className="panel">
        <p className="num" data-tone={rolling ? "roll" : now >= BUYS ? "less" : now < 0 ? "more" : "even"}>
          <span className="txt" aria-hidden={rolling}>{say(now)}</span>
          <span className="reel" aria-hidden="true" data-p="digits" style={start.digits}>
            {wheel("d100")}
            {wheel("d10")}
            {wheel("d1")}
            <span className="pc" />
            <span className="word">
              <i className="w-more" data-p="more" style={start.more} />
              <i className="w-less" data-p="less" style={start.less} />
            </span>
          </span>
        </p>
        {sold ? (
          <p className="per cash">
            Sold for RM{PRICE} after {picks}!
          </p>
        ) : (
          <p className="per">electricity than the 3 days before</p>
        )}
        <div className="slot">
          {stage !== "stamped" ? (
            <>
              <div className="two-btns">
                <button className="btn big" onClick={pick} aria-disabled={sold}>
                  Pick other days
                </button>
                <button className="btn primary big" onClick={sell} aria-disabled={sold}>
                  Sell it
                </button>
              </div>
              <Pocket hidden={hidden} />
            </>
          ) : (
            <>
              <Unrolled hidden={hidden} />
              {!done && <Pocket hidden={hidden} leaving />}
            </>
          )}
          {stage === "stamped" && (
            <div className="after">
              <p className="lesson">{LESSON}</p>
              <div className="two-btns">
                <a ref={next} className="btn primary big" href="#claim">
                  Check a claim
                </a>
                <button className="btn big" onClick={again}>
                  Play again
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
      <p className="sr" role="status">
        {rolling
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

/** The results the seller put away: slips in a jacket pocket. When the stamp is down the pocket goes and its slips unroll. */
const Pocket = ({ hidden, leaving }: { hidden: number[]; leaving?: boolean }) => {
  const Slip = leaving ? "b" : "s";
  return (
    <div className={`bin pocket ${leaving ? "leaving" : ""}`} aria-hidden={leaving}>
      <div className="slips">
        {hidden.map((p, k) => (
          <Slip key={k}>
            <i>{say(p)}</i>
          </Slip>
        ))}
      </div>
      {!hidden.length && (
        <svg className="ghost" viewBox="0 0 92 50" aria-hidden="true">
          <path d="M8 49V8q0-5 5-5h52q5 0 5 5v41" />
          <path className="gone" d="M17 17h44" />
          <path className="into" d="M83 12v24m-6-6 6 6 6-6" />
        </svg>
      )}
      <div className="cloth">{hidden.length > 0 && !leaving && <span>Hidden:</span>}</div>
    </div>
  );
};

/** The same results once the stamp is down: bills as long as the electricity those days used. */
const Unrolled = ({ hidden }: { hidden: number[] }) =>
  hidden.length > 0 && (
    <div className="bin open">
      <span>You never showed them:</span>
      <div className="slips">
        {hidden.map((p, k) => (
          <s key={k} style={{ "--k": Math.min(k, 7), "--use": (100 - p) / 100 } as React.CSSProperties}>
            <i>{say(p)}</i>
          </s>
        ))}
      </div>
    </div>
  );

const Stamper = () => (
  <svg className="stamper" viewBox="0 0 160 150" aria-hidden="true">
    <ellipse cx="80" cy="26" rx="27" ry="24" fill="#7e4724" />
    <ellipse cx="72" cy="18" rx="10" ry="7" fill="#b8753f" />
    <path d="M69 46h22l6 48H63z" fill="#9a5a30" />
    <rect x="14" y="92" width="132" height="34" rx="9" fill="#7e4724" />
    <rect x="14" y="92" width="132" height="10" rx="5" fill="#9a5a30" />
    <rect x="20" y="126" width="120" height="13" rx="3" fill="#c8321f" />
  </svg>
);
