"use client";

// The front page game, with one action: you hold a "power-saving" plug that does nothing, and you pick the 3 days that sell it.
// Every slip is a real comparison of 3 days with the 3 days before, with no change on record (data/seller-game.json,
// scripts/seller-game.ts). It shows one clue, how long the air conditioner ran before and after, and the clue is the way to win: days
// when it ran less used less. Which slips meet in a hand is arranged (lib/hands.ts). The plug, its claim, the customer, her room and
// the price are made up. She buys from a fixed limit on (BUYS). The stamp is what JimatProof's own rules answer on 6 days: too early.

import { type ReactNode, useEffect, useRef, useState } from "react";
import { VERDICT_LABEL } from "@/lib/claims";
import { clue, deal, type SellerGame, type Slip } from "@/lib/hands";
import Room, { BUYS, pose } from "./Room";
import { BILL_TOP, HIGH, pic, WIDE } from "./stage/cast";
import { type Beat, play, type Play } from "./stage/play";

export type { SellerGame };

const PRICE = 200;
/** What the sale was made of. One slip sells with no change in the running time; then it was luck, and the page must not say more. */
export const lessonOf = (ran: number) => ["The plug did nothing.", ran < 0 ? "You picked days the AC ran less." : "You picked lucky days."];
/** Milliseconds: the number rolls, the sale is held, the stamp plays. */
const ROLL = 560;
const HOLD = 1350;
const STAMP = 1500;

const say = (p: number) => `${Math.abs(p)}% ${p < 0 ? "more" : "less"}`;
const still = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** What she does about a number: her face and her words. */
const REACTIONS: { from: number; mood: string; says: (p: number) => string }[] = [
  { from: BUYS, mood: "joy", says: () => "I’ll take it!" },
  // The best slip of the first hand is 9% or 19%: both must tell the player that this was the right way.
  { from: 9, mood: "hope", says: (p) => `${p}%? Almost…` },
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
    value: () => at.current,
  };
}

export default function SellIt({ game, children }: { game: SellerGame; children?: ReactNode }) {
  // It opens on the worst number, which nobody would buy, so there is something to fix.
  const opening = game.threeDays[0];
  const first: Slip = { id: 0, pct: opening, ran: game.ran[0] };
  const [shown, setShown] = useState(first);
  const now = shown.pct;
  const [hidden, setHidden] = useState<Slip[]>([]);
  const [rolling, setRolling] = useState(false);
  const [stage, setStage] = useState<"pick" | "sold" | "stamped">("pick");
  // The stamp has landed and the way on is open. A tap or a key during the sale jumps there.
  const [done, setDone] = useState<false | "played" | "skipped">(false);
  const [away, setAway] = useState(false);
  const root = useRef<HTMLElement>(null);
  // The hands still to come, the three slips on the table (none until the page is alive: they are dealt by chance), and the one taken.
  const hands = useRef<Slip[][]>([]);
  const [hand, setHand] = useState<{ no: number; slips: Slip[] }>({ no: 0, slips: [] });
  const [taken, setTaken] = useState<number | null>(null);
  /** Nobody picks a slip before it can be seen. */
  const dealtAt = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const next = useRef<HTMLAnchorElement>(null);
  const restart = useRef(false);
  const soldAt = useRef(0);
  /** When the way on opened: a key pressed once too often in the game must not leave the page. */
  const doneAt = useRef(0);
  const reel = useRoll(root, opening);

  const deals = (no: number) => {
    if (!hands.current.length) hands.current = deal(game, BUYS, no > 0);
    setHand({ no: no + 1, slips: hands.current.shift()! });
    setTaken(null);
    dealtAt.current = performance.now();
  };
  useEffect(() => {
    hands.current = [];
    deals(0);
    return () => clearTimeout(timer.current);
    // The first hand is dealt once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (done) {
      doneAt.current = performance.now();
      next.current?.focus({ preventScroll: true });
      // On a short screen, or after many tries, the way on is just below the edge. Nothing moves when it already shows.
      next.current?.scrollIntoView({ block: "nearest", behavior: still() ? "auto" : "smooth" });
    } else if (restart.current) root.current?.querySelector<HTMLButtonElement>(".pick")?.focus({ preventScroll: true });
    restart.current = false;
  }, [done]);
  // Nothing keeps moving in a room nobody is looking at.
  useEffect(() => {
    const eye = new IntersectionObserver(([e]) => setAway(!e.isIntersecting));
    if (root.current) eye.observe(root.current);
    return () => eye.disconnect();
  }, []);

  const sold = stage !== "pick";
  function pick(e: React.MouseEvent, k: number) {
    // A tap too many never picks a second slip, and never skips the stamp.
    e.stopPropagation();
    const slip = hand.slips[k];
    if (sold || rolling || taken !== null || !slip || performance.now() - dealtAt.current < 250) return;
    const got = slip.pct;
    // The slip flies to the bill in her hand, wherever the layout puts the painting.
    const slot = e.currentTarget as HTMLElement, from = slot.getBoundingClientRect(), to = root.current?.querySelector(".scene")?.getBoundingClientRect();
    if (to) {
      slot.style.setProperty("--fx", `${Math.round(to.left + (to.width * BILL_TOP[0]) / WIDE - from.left - from.width / 2)}px`);
      slot.style.setProperty("--fy", `${Math.round(to.top + (to.height * (BILL_TOP[1] + 90)) / HIGH - from.top - from.height / 2)}px`);
    }
    setTaken(k);
    setHidden((h) => [...h, shown]);
    setShown(slip);
    setRolling(true);
    reel.roll(got, () => {
      setRolling(false);
      if (got >= BUYS) sell();
      else deals(hand.no);
    });
  }
  function sell() {
    setStage("sold");
    soldAt.current = performance.now();
    timer.current = setTimeout(() => {
      setStage("stamped");
      timer.current = setTimeout(() => setDone("played"), still() ? 0 : STAMP);
    }, HOLD);
  }
  function skip() {
    if (!sold || done || performance.now() - soldAt.current < 700) return;
    clearTimeout(timer.current);
    setStage("stamped");
    setDone("skipped");
  }
  function again(e: React.MouseEvent) {
    e.stopPropagation();
    clearTimeout(timer.current);
    hands.current = [];
    deals(0);
    setShown(first);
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
  // The painted scene acts out the same state (stage/play.ts). Where it cannot be drawn, the still pictures in Room.tsx stay.
  const scene = useRef<Play | null>(null);
  const beat: Beat = { mood, stage, fresh, rolling, skipped: done === "skipped", n: hidden.length };
  useEffect(() => {
    const canvas = root.current?.querySelector("canvas");
    if (canvas) scene.current = play(canvas, root.current!, reel.value, beat);
    return () => scene.current?.close();
    // The scene is opened once; what changes later goes through set().
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => scene.current?.set(beat));
  useEffect(() => scene.current?.away(away), [away]);
  const lesson = lessonOf(shown.ran);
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
          <Room opening={opening} mood={mood} sold={sold} stamped={stage === "stamped"} />
          <p className="bubble" aria-hidden="true" key={customer}>
            {customer}
          </p>
          {stage === "stamped" && (
            <div className="hero">
              <p className="stamp">
                <small>JimatProof</small>
                {VERDICT_LABEL.too_early}
              </p>
              <img className="stamper" src={pic("stamp")} alt="" draggable={false} />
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
              <p className="cue" id="cue">
                Pick 3 days to show her
              </p>
              <div className="hand" role="group" aria-labelledby="cue">
                {[0, 1, 2].map((k) => (
                  <button key={k} className="pick" onClick={(e) => pick(e, k)} aria-disabled={sold || rolling || !hand.slips[k]} aria-label={hand.slips[k] && clue(hand.slips[k].ran)} data-taken={taken === null ? undefined : taken === k}>
                    {/* A new hand is new paper; the button stays, so the keyboard keeps its place. */}
                    <span key={hand.no} className="paper">
                      <Clue ran={hand.slips[k]?.ran} />
                    </span>
                  </button>
                ))}
              </div>
              <Pocket hidden={hidden} />
            </>
          ) : (
            <>
              <Unrolled hidden={hidden} />
              {!done && <Pocket hidden={hidden} leaving />}
              <div className="after">
                <p className="lesson">
                  {lesson.map((x) => (
                    <span key={x}>{x} </span>
                  ))}
                </p>
                <a ref={next} className="btn primary big" href="/try" onClick={(e) => performance.now() - doneAt.current < 500 && e.preventDefault()}>
                  Check what you were told
                </a>
                <button className="quiet" onClick={again}>
                  {hidden.length > 2 ? "Play again: 2 tries is possible" : "Play again"}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
      <p className="sr" role="status">
        {rolling || fresh ? "" : stage === "stamped" ? `JimatProof says: ${VERDICT_LABEL.too_early}. ${lesson.join(" ")}` : `${say(now)} electricity. Customer: ${customer}${sold ? ` ${tries}` : ""}`}
      </p>
    </section>
  );
}

/** The clue on a slip: how long the air conditioner ran, before and after. The first bar is the same on every slip. */
const BAR = 13;
/** One stroke of a wet brush: a wide pale one, a narrower one a little off it. */
const stroke = (n: number, y: number, off = 0) => `M${14 + off} ${y + off * 0.5}c${n * 4} ${n % 2 ? -1.8 : 1.6} ${n * 9} ${n % 2 ? 1.6 : -1.5} ${n * BAR - off * 1.6} ${off * 0.4}`;
const Bars = ({ ran, y, gap }: { ran: number; y: number; gap: number }) => (
  <>
    {[["was", 3, y] as const, ["ran", 3 + ran, y + gap] as const].map(([name, n, at]) => (
      <g key={name} className={name}>
        <path pathLength={1} d={stroke(n, at)} />
        <path pathLength={1} d={stroke(n, at, 1.4)} />
      </g>
    ))}
  </>
);
const Clue = ({ ran }: { ran?: number }) => (
  <svg viewBox="0 0 92 74" aria-hidden="true">
    <g className="ac">
      <path className="box" d="M23.500 4.500q22-1.800 45.500.300 2.300.200 2.200 2.500l-.400 12.700q-.200 2.300-2.500 2.300-22.500 1.300-44.500-.200-2.300-.200-2.300-2.400l-.300-12.700q0-2.300 2.300-2.500Z" />
      <path d="M26.500 16.800q19 1.300 39.500 0M35.500 26.500q-3 2.600.200 5.600M46.300 26.800q-3 2.600.200 5.600M57 26.500q-3 2.600.200 5.600" />
    </g>
    {ran !== undefined && <Bars ran={ran} y={44} gap={17} />}
  </svg>
);

/** The results the seller put away, each with its clue, so that the rule can be read off them: slips in a jacket pocket. When the stamp is down the pocket goes and its slips unroll. */
const Pocket = ({ hidden, leaving }: { hidden: Slip[]; leaving?: boolean }) => {
  const Tag = leaving ? "b" : "s";
  return (
    <div className={`bin pocket ${leaving ? "leaving" : ""}`} aria-hidden={leaving}>
      <div className="slips">
        {hidden.map(({ pct, ran }, k) => (
          <Tag key={k}>
            <i>
              <span>{say(pct)}</span>
              <svg viewBox="0 10 92 26" aria-hidden="true">
                <Bars ran={ran} y={17} gap={13} />
              </svg>
            </i>
          </Tag>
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
const Unrolled = ({ hidden }: { hidden: Slip[] }) =>
  hidden.length > 0 && (
    <div className="bin open" role="group" aria-label="Results you did not show">
      <div className="slips">
        {hidden.map(({ pct }, k) => (
          <s key={k} style={{ "--k": Math.min(k, 7), "--use": (100 - pct) / 100 } as React.CSSProperties}>
            <i>{say(pct)}</i>
          </s>
        ))}
      </div>
    </div>
  );
