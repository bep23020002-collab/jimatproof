"use client";

// The front page game, with one action: you hold a "power-saving" plug that does nothing, and you try other days until the number sells it.
// Every number is a real comparison of 3 days with the 3 days before, with no change on record (data/seller-game.json,
// scripts/seller-game.ts), drawn in random order without repeats; only the plug, its claim, the customer, her room and the price are
// made up. She buys from a fixed limit on (BUYS). The stamp is what JimatProof's own rules answer on 6 days: too early to tell.

import { type ReactNode, useEffect, useRef, useState } from "react";
import { VERDICT_LABEL } from "@/lib/claims";
import Room, { BUYS, pose, take } from "./Room";

export interface SellerGame {
  /** How much less the total was, in whole percent; minus means more. Sorted by size, no dates. */
  threeDays: number[];
}

const PRICE = 200;
const LESSON = "The plug did nothing. You picked lucky days.";
/** Milliseconds: the number rolls, she takes the plug, the sale is held, the stamp plays. */
const ROLL = 560;
const TAKE = 420;
const HOLD = 1350;
const STAMP = 1500;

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

/** What she does about a number: her face and her words. */
const REACTIONS: { from: number; mood: string; says: (p: number) => string }[] = [
  { from: BUYS, mood: "joy", says: () => "I’ll take it!" },
  { from: 10, mood: "hope", says: (p) => `${p}%? Almost…` },
  { from: 0, mood: "flat", says: (p) => `Only ${p}%?` },
  { from: -29, mood: "no", says: () => "That’s more. No!" },
  { from: -Infinity, mood: "glare", says: () => "WAY more?!" },
];
export const reactionTo = (p: number) => REACTIONS.find((r) => p >= r.from)!;

/** Moves the number and everything in the room that follows it from the old value to the new one, and never past it. */
function useRoll(root: React.RefObject<HTMLElement | null>, opening: number) {
  const at = useRef(opening);
  const frame = useRef(0);
  const put = (parts: Record<string, React.CSSProperties>) => {
    for (const [name, css] of Object.entries(parts))
      root.current?.querySelectorAll<SVGElement | HTMLElement>(`[data-p="${name}"]`).forEach((el) => {
        for (const [k, x] of Object.entries(css)) el.style.setProperty(k, String(x));
      });
  };
  const show = (v: number) => {
    at.current = v;
    put(pose(v));
    // The meter turns as fast as the electricity used.
    root.current?.querySelector(".spin")?.getAnimations?.().forEach((a) => (a.playbackRate = (100 - v) / 100));
  };
  const stop = () => cancelAnimationFrame(frame.current);
  useEffect(() => stop, []);
  /** Runs draw(0..1) for so many milliseconds, then end(). With less motion it is at the end at once. */
  const run = (ms: number, draw: (t: number) => void, end?: () => void) => {
    stop();
    const t0 = performance.now();
    const step = (now: number) => {
      const t = still() ? 1 : Math.min(1, Math.max(0, (now - t0) / ms));
      draw(t);
      if (t === 1) return end?.();
      frame.current = requestAnimationFrame(step);
    };
    step(t0);
  };
  return {
    roll(to: number, end: () => void) {
      const from = at.current;
      run(ROLL, (t) => show(t === 1 ? to : from + (to - from) * (1 - (1 - t) ** 3.4)), end);
    },
    /** Her hand is on the plug: she waits a moment, then takes it to her side. */
    take() {
      run(TAKE + 180, (t) => {
        const k = Math.max(0, (t * (TAKE + 180) - 180) / TAKE);
        put(take(k * k * (3 - 2 * k)));
      });
    },
    taken() {
      stop();
      put(take(1));
    },
  };
}

export default function SellIt({ game, children }: { game: SellerGame; children?: ReactNode }) {
  // It opens on the worst number, which nobody would buy, so there is something to fix.
  const opening = game.threeDays[0];
  const [now, setNow] = useState(opening);
  const [hidden, setHidden] = useState<number[]>([]);
  const [rolling, setRolling] = useState(false);
  const [stage, setStage] = useState<"pick" | "sold" | "stamped">("pick");
  // The stamp has landed and the way on is open. A tap or a key during the sale jumps there.
  const [done, setDone] = useState<false | "played" | "skipped">(false);
  const [away, setAway] = useState(false);
  const root = useRef<HTMLElement>(null);
  const deck = useRef<number[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const next = useRef<HTMLAnchorElement>(null);
  const restart = useRef(false);
  const soldAt = useRef(0);
  /** When the way on opened: a key pressed once too often in the game must not leave the page. */
  const doneAt = useRef(0);
  const reel = useRoll(root, opening);

  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (done) {
      doneAt.current = performance.now();
      next.current?.focus({ preventScroll: true });
      // On a short screen, or after many tries, the way on is just below the edge. Nothing moves when it already shows.
      next.current?.scrollIntoView({ block: "nearest", behavior: still() ? "auto" : "smooth" });
    } else if (restart.current) root.current?.querySelector<HTMLButtonElement>(".go")?.focus({ preventScroll: true });
    restart.current = false;
  }, [done]);
  // Nothing keeps moving in a room nobody is looking at.
  useEffect(() => {
    const eye = new IntersectionObserver(([e]) => setAway(!e.isIntersecting));
    if (root.current) eye.observe(root.current);
    return () => eye.disconnect();
  }, []);

  const sold = stage !== "pick";
  function pick(e?: React.MouseEvent) {
    // A tap too many never throws away a number she is about to buy, and never skips the stamp.
    e?.stopPropagation();
    if (sold || now >= BUYS) return;
    if (!deck.current.length) {
      const rest = [...game.threeDays];
      rest.splice(rest.indexOf(now), 1);
      deck.current = shuffle(rest);
    }
    const got = deck.current.pop()!;
    setHidden((h) => [...h, now]);
    setNow(got);
    setRolling(true);
    reel.roll(got, () => {
      setRolling(false);
      if (got >= BUYS) sell();
    });
  }
  function sell() {
    setStage("sold");
    soldAt.current = performance.now();
    reel.take();
    timer.current = setTimeout(() => {
      setStage("stamped");
      timer.current = setTimeout(() => setDone("played"), still() ? 0 : STAMP);
    }, HOLD);
  }
  function skip() {
    if (!sold || done || performance.now() - soldAt.current < 700) return;
    clearTimeout(timer.current);
    reel.taken();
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
    setRolling(true);
    reel.roll(opening, () => setRolling(false));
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

  const fresh = !hidden.length && !rolling;
  const reaction = reactionTo(now);
  const customer = rolling ? "…" : fresh ? "Does it save power?" : reaction.says(now);
  const mood = rolling ? "look" : stage === "stamped" ? "shock" : fresh ? "worry" : reaction.mood;
  const tries = `Sold in ${hidden.length} ${hidden.length === 1 ? "try" : "tries"}.`;
  const start = pose(opening);
  const wheel = (name: string) => (
    <span className="wheel">
      <i data-p={name} style={start[name]} />
    </span>
  );

  return (
    <section ref={root} className="sell" aria-label="Game: sell a “power-saving” plug that does nothing. The numbers are from one air conditioner." data-stage={stage} data-mood={mood} data-fresh={fresh || undefined} data-done={done || undefined} data-away={away || undefined} onClick={skip}>
      {children}
      <div className="scene">
        <div className="quake">
          <Room opening={opening} n={hidden.length} cash={sold} />
          <button className="days" onClick={pick} tabIndex={-1} aria-hidden="true" />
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
        {sold ? <p className="per cash">{tries}</p> : <p className="per">electricity than the 3 days before</p>}
        <div className="slot">
          {stage !== "stamped" ? (
            <>
              <button className="btn primary big go" onClick={pick} aria-disabled={sold}>
                Try other days
              </button>
              <Pocket hidden={hidden} />
            </>
          ) : (
            <>
              <Unrolled hidden={hidden} />
              {!done && <Pocket hidden={hidden} leaving />}
              <div className="after">
                <p className="lesson">{LESSON}</p>
                <a ref={next} className="btn primary big" href="/try" onClick={(e) => performance.now() - doneAt.current < 500 && e.preventDefault()}>
                  Check what you were told
                </a>
                <button className="quiet" onClick={again}>
                  Play again
                </button>
              </div>
            </>
          )}
        </div>
      </div>
      <p className="sr" role="status">
        {rolling || fresh ? "" : stage === "stamped" ? `JimatProof says: ${VERDICT_LABEL.too_early}. ${LESSON}` : `${say(now)} electricity. Customer: ${customer}${sold ? ` ${tries}` : ""}`}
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
      <div className="cloth" />
    </div>
  );
};

/** The same results once the stamp is down: bills as long as the electricity those days used. */
const Unrolled = ({ hidden }: { hidden: number[] }) =>
  hidden.length > 0 && (
    <div className="bin open" role="group" aria-label="Results you did not show">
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
