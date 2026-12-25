// The painted living room behind the seller game. It is a picture, not a record: what moves here follows one number, the
// share of electricity used against the 3 days before (data/seller-game.json). It shows "ran longer" or "ran shorter",
// never why. The drawings were made with an image generator and cut out (README, tools); stage/play.ts moves them.
// The still pictures here come first and stay when a browser cannot draw the moving ones. Parts marked data-p follow the number.

import type { CSSProperties } from "react";
import { ARM, ARM_K, ARM_X, ARM_Y, BILL_TOP, billLength, type Box, HER, HER_AT, HIGH, HOLDS, MUG, NOTE, OPEN_HAND, PALM, pic, POSE_FOR, POSES, TABLE, TAG, TAG_HERS, TAG_HIS, WIDE } from "./stage/cast";
import { SPILL } from "./stage/play";

/** Length of the still bill's paper, in scene units. */
const PAPER = 800;

export { BUYS, reach } from "./stage/cast";

/** Where every part that follows the number stands (percent less; minus means more). The length is in proportion. */
export function pose(p: number): Record<string, CSSProperties> {
  const use = (100 - p) / 100;
  const a = Math.abs(p);
  const ones = a % 10;
  const carry = Math.max(0, ones - 9);
  const tens = (Math.floor(a / 10) % 10) + carry;
  const hundreds = Math.floor(a / 100) + (Math.floor(a / 10) % 10 === 9 ? carry : 0);
  const showTens = Math.min(1, Math.max(0, a - 9));
  const showHundreds = Math.min(1, Math.max(0, a - 99));
  // "less" is a shorter word than "more": this keeps the pair in the middle.
  const lean = Math.min(1, Math.max(0, (p + 5) / 10));
  const wind = Math.min(1, Math.max(0, (use - 0.62) / 1.2));
  return {
    d1: { transform: `translateY(${-ones / 11 * 100}%)` },
    d10: { transform: `translateY(${-tens / 11 * 100}%)`, opacity: showTens },
    d100: { transform: `translateY(${-hundreds / 11 * 100}%)`, opacity: showHundreds },
    digits: { "--blank": 2 - showTens - showHundreds, "--lean": lean } as CSSProperties,
    more: { opacity: p < 0 ? 1 : 0 },
    less: { opacity: p < 0 ? 0 : 1 },
    paper: { transform: `translateY(${(billLength(p) / PAPER - 1) * 100}%)` },
    wind: { opacity: wind === 0 ? 0 : 0.35 + wind * 0.65 },
  };
}

const pc = (x: number, of: number) => `${(x / of) * 100}%`;
const put = ([x, y, w, h]: Box, more?: CSSProperties): CSSProperties => ({ left: pc(x, WIDE), top: pc(y, HIGH), width: pc(w, WIDE), height: pc(h, HIGH), ...more });
const her: Box = [HER_AT.x, HER_AT.y + HER[1] * HER_AT.k, HER[2] * HER_AT.k, HER[3] * HER_AT.k];
const arm = (box: Box, x: number): Box => [x + box[0] * ARM_K, ARM_Y + box[1] * ARM_K, box[2] * ARM_K, box[3] * ARM_K];
/** Shows only a part of a drawing of her. */
const only = (x0: number, y0: number, x1: number, y1: number) => `inset(${pc(y0 - HER[1], HER[3])} ${pc(HER[2] - x1, HER[2])} ${pc(HER[1] + HER[3] - y1, HER[3])} ${pc(x0, HER[2])})`;
const words = (x: number, y: number, deg = 0): CSSProperties => ({ transform: `translate(${((x / WIDE) * 100).toFixed(2)}cqw, ${((y / WIDE) * 100).toFixed(2)}cqw) translate(-50%, -50%) rotate(${deg}deg)` });
const Img = ({ name, style, cls, p }: { name: string; style: CSSProperties; cls?: string; p?: string }) => <img src={pic(name)} alt="" decoding="async" draggable={false} className={cls} style={style} data-p={p} />;

export default function Room({ opening, mood, sold, stamped }: { opening: number; mood: string; sold: boolean; stamped: boolean }) {
  const start = pose(opening);
  // "look" is a glance: until the number stands she keeps the face of the first drawing.
  const face = POSE_FOR[mood] ?? "worry";
  const front = POSES[face].front;
  const tag = sold ? TAG_HERS : [ARM_X.offer + TAG_HIS[0], TAG_HIS[1]];
  return (
    <div className="paint" role="img" aria-label="Painted scene: a woman at her table holds the bill of one air conditioner and looks at a seller’s hand, which offers her a plug with a tag: saves 30%.">
      <div className="still">
        <Img name="room" style={put([0, 0, WIDE, HIGH])} />
        {face === "hope" && <Img name="arm" style={put(arm(ARM, ARM_X.tease))} />}
        <Img key={`b-${face}`} name={`aunty-${face}`} cls="her" style={put(her)} />
        <Img name="room" style={put([0, 0, WIDE, HIGH], { clipPath: `inset(${pc(TABLE, HIGH)} 0 0 0)` })} />
        {front > 0 && <Img key={`f-${face}`} name={`aunty-${face}`} cls="her" style={put(her, { clipPath: only(0, 1310, front, 1480) })} />}
        <Img name="mug" style={put(MUG)} />
        {sold ? !stamped && <Img name="hand" style={put(arm(OPEN_HAND, ARM_X.open))} /> : face !== "hope" && <Img name="arm" style={put(arm(ARM, ARM_X.offer))} />}
        {!stamped && <Img name="tag" style={put([tag[0] - (face === "hope" ? ARM_X.offer - ARM_X.tease : 0) - TAG.ring[0], tag[1], TAG.w, TAG.h])} />}
        <div className="hang" style={put([BILL_TOP[0] - 100, BILL_TOP[1], 190, PAPER])}>
          <Img name="bill" p="paper" style={{ width: "100%", height: "100%", ...start.paper }} />
        </div>
        <Img key={`h-${face}`} name={`aunty-${face}`} cls="her" style={put(her, { clipPath: only(...HOLDS.clip) })} />
        {sold && !stamped && <Img name="note" style={put([PALM[0] - NOTE.w / 2, PALM[1] - NOTE.h / 2, NOTE.w, NOTE.h])} />}
      </div>
      <canvas style={{ height: `${((HIGH + SPILL) / HIGH) * 100}%` }} aria-hidden="true" />
      {/* what sellers of such plugs say: the tag alone tells what this plug claims to be */}
      <p className="saves" data-t="tag" style={words(tag[0], tag[1] + 122)}>
        SAVES <b>30%</b>
      </p>
      <p className="billhead" data-t="head" style={words(BILL_TOP[0] + 1, BILL_TOP[1] + 92, 0)}>
        One air conditioner
      </p>
      {sold && (
        <p className="notes" data-t="cash" style={words(PALM[0], PALM[1])}>
          RM200
        </p>
      )}
    </div>
  );
}

/** Her with a bill, small, for the pages where someone asks. Decoration: it says nothing the words beside it do not say. */
export function Asker({ mood }: { mood: "worry" | "flat" | "hope" | "look" }) {
  const face = `aunty-${POSE_FOR[mood] ?? "worry"}`;
  const [x, y, w, h] = her;
  return (
    <span className="asker" data-mood={mood} aria-hidden="true">
      <img src={pic(face)} alt="" width={880} height={859} decoding="async" />
      <span className="hang" style={{ left: pc(BILL_TOP[0] - 100 - x, w), top: pc(BILL_TOP[1] - y, h), width: pc(190, w), height: pc(270, h) }}>
        <img src={pic("bill")} alt="" decoding="async" />
      </span>
      <img src={pic(face)} alt="" decoding="async" style={{ clipPath: only(...HOLDS.clip) }} />
    </span>
  );
}

