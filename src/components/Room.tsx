// The drawn living room behind the seller game. It is a picture, not a record: what moves here follows one number, the
// share of electricity used against the 3 days before (data/seller-game.json). It shows "ran longer" or "ran shorter",
// never why. Parts marked data-p are moved by SellIt.tsx while the number rolls; the rest is moved by home.css.

import type { CSSProperties } from "react";

/** Length of the bill in her hands when the 3 days used exactly as much as the 3 days before, in drawing units. */
const BILL = 105;
const PAPER = 226;
/** How far the clock is swept for the same amount, in degrees. */
const SWEEP = 165;

/** From here on she buys: 20% less or better, the same for every number and every game. Stated on /details. */
export const BUYS = 20;
/** Her free hand swings from the bill to the plug around her elbow, in degrees. */
const SWING = -107;
const ELBOW = [190, 238];
const HAND = [213, 190];
const hand = (deg: number) => {
  const a = (deg * Math.PI) / 180;
  const [x, y] = [HAND[0] - ELBOW[0], HAND[1] - ELBOW[1]];
  return [ELBOW[0] + x * Math.cos(a) - y * Math.sin(a), ELBOW[1] + x * Math.sin(a) + y * Math.cos(a)];
};
/** How far she reaches, 0 to 1: nothing for a clearly higher bill, almost there just below the limit, and she has it from the limit on. */
export const reach = (p: number) => (p >= BUYS ? 1 : p > BUYS - 1 ? 0.8 + (p - BUYS + 1) * 0.2 : 0.8 * Math.max(0, (p + 15) / (BUYS + 14)));
/** She takes the plug: k goes from 0 (her hand is on it) to 1 (it is with her). The plug moves exactly with her hand. */
export function take(k: number): Record<string, CSSProperties> {
  const deg = SWING * (1 - 0.72 * k);
  const [x0, y0] = hand(SWING);
  const [x, y] = hand(deg);
  return { reach: { transform: `rotate(${deg}deg)` }, plug: { transform: `translate(${x - x0}px, ${y - y0}px)` } };
}

/** Where every moving part stands for a number (percent less; minus means more). Lengths and angles are in proportion. */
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
  const turn = use * SWEEP;
  const wind = Math.min(1, Math.max(0, (use - 0.62) / 1.2));
  return {
    d1: { transform: `translateY(${-ones / 11 * 100}%)` },
    d10: { transform: `translateY(${-tens / 11 * 100}%)`, opacity: showTens },
    d100: { transform: `translateY(${-hundreds / 11 * 100}%)`, opacity: showHundreds },
    digits: { "--blank": 2 - showTens - showHundreds, "--lean": lean } as CSSProperties,
    more: { opacity: p < 0 ? 1 : 0 },
    less: { opacity: p < 0 ? 0 : 1 },
    paper: { transform: `translateY(${use * BILL - PAPER}px)` },
    pie1: { transform: `rotate(${Math.min(180, turn)}deg)` },
    pie2: { transform: `rotate(${Math.min(180, Math.max(0, turn - 180))}deg)` },
    hour: { transform: `rotate(${turn}deg)` },
    minute: { transform: `rotate(${turn * 6}deg)` },
    wind: { transform: `scaleY(${0.35 + wind * 0.65})`, opacity: wind === 0 ? 0 : 0.35 + wind * 0.65 },
    flap: { transform: `scaleY(${1 - wind * 0.68})` },
    reach: { transform: `rotate(${SWING * reach(p)}deg)` },
    thumb: { opacity: reach(p) > 0.02 ? 0 : 1 },
    plug: { transform: "translate(0px, 0px)" },
  };
}

const SKIN = "#c98d62";
const SHADE = "#b27549";
const HAIR = "#dcd8dd";
const HAIR2 = "#bfb8c4";
const BLOUSE = "#ea6a4b";
const BLOUSE2 = "#d25538";
const PAPERC = "#fff6e2";
const INK = "#2a1c17";
const WOOD = "#9a5a30";

/** A small five-petal flower on her blouse. */
const Flower = ({ x, y, s = 1 }: { x: number; y: number; s?: number }) => (
  <g transform={`translate(${x} ${y}) scale(${s})`}>
    {[0, 72, 144, 216, 288].map((r) => (
      <ellipse key={r} cx="0" cy="-4.2" rx="2.7" ry="3.6" fill="#ffe0bd" transform={`rotate(${r})`} />
    ))}
    <circle r="2.1" fill="#ffc233" />
  </g>
);

/** Three days marked on a calendar without dates. */
const Leaf = ({ n }: { n: number }) => {
  const at = (n * 7 + 3) % 18;
  return (
    <>
      <rect x="161" y="76" width="48" height="50" rx="3" fill={PAPERC} />
      {Array.from({ length: 20 }, (_, k) => (
        <rect key={k} x={165.5 + (k % 5) * 8.2} y={82 + Math.floor(k / 5) * 10.2} width="6.4" height="7.4" rx="1.6" fill={k >= at && k < at + 3 ? "#ea6a4b" : "#e6d9bd"} />
      ))}
    </>
  );
};

/** The forearm that holds the bill or goes for the plug. It turns around her elbow. */
const FreeArm = (moved: { style?: CSSProperties }) => (
  <g {...moved} className="freearm">
    <g fill="none" strokeLinecap="round">
      <path d="M190 238l23-46" stroke={SKIN} strokeWidth="16" />
      <path d="M190 238l8.500-17" stroke="#e0603f" strokeWidth="22" />
      <path d="M189.500 211l19 9.500" stroke="#ffe0bd" strokeWidth="4" />
    </g>
    <circle cx="213" cy="190" r="10" fill={SKIN} />
  </g>
);

/** The customer on her sofa. Not a real person. Her face follows data-mood (look.css). */
const Customer = ({ arm = true }: { arm?: boolean }) => (
  <>
    {/* sofa */}
    <g>
      <rect x="172" y="160" width="246" height="150" rx="16" fill={WOOD} />
      <rect x="182" y="168" width="110" height="140" rx="14" fill="#2b8272" />
      <rect x="296" y="168" width="112" height="140" rx="14" fill="#2b8272" />
      <rect x="164" y="226" width="24" height="90" rx="10" fill="#7e4724" />
      <rect x="402" y="226" width="24" height="90" rx="10" fill="#7e4724" />
    </g>

    {/* the customer */}
    <g className="aunty">
      <path d="M250 154c-22 4-44 8-49 30-5 26-7 78-7 126h136c0-48-2-100-7-126-5-22-27-26-49-30z" fill={BLOUSE} />
      <Flower x={222} y={252} /><Flower x={300} y={262} s={1.1} /><Flower x={262} y={286} s={0.9} /><Flower x={236} y={222} s={0.8} /><Flower x={290} y={222} s={0.8} /><Flower x={222} y={290} s={0.8} /><Flower x={262} y={244} s={0.85} />
      <path d="M248 138h28v18c0 9-6 17-14 17s-14-8-14-17z" fill={SHADE} />
      <path d="M246 154c2 12 8 20 16 20s14-8 16-20" fill="none" stroke="#ffe0bd" strokeWidth="3.500" strokeLinecap="round" />

      <g className="head">
        <circle cx="262" cy="67" r="15" fill={HAIR2} />
        <path d="M252 62c4-5 14-6 19-1" fill="none" stroke={HAIR} strokeWidth="3" strokeLinecap="round" />
        <path d="M225 118c-5-30 10-46 37-46s42 16 37 46c-1 8-4 12-7 14h-60c-3-2-6-6-7-14z" fill={HAIR2} />
        <circle cx="229" cy="117" r="7" fill={SHADE} /><circle cx="295" cy="117" r="7" fill={SHADE} />
        <circle cx="228" cy="127" r="3" fill="#ffc233" /><circle cx="296" cy="127" r="3" fill="#ffc233" />
        <path d="M231 108c0-18 12-28 31-28s31 10 31 28v10c0 19-14 32-31 32s-31-13-31-32z" fill={SKIN} />
        <path d="M228 113c-2-26 12-39 35-39 22 0 35 13 33 39-4-12-12-19-22-23-13 8-34 6-46 23z" fill={HAIR} />
        <path d="M274 90c-7-6-9-11-9-15M246 97c5-4 10-6 16-7" fill="none" stroke={HAIR2} strokeWidth="2" strokeLinecap="round" />
        <g className="face">
          <ellipse cx="241" cy="130" rx="6.500" ry="4.500" fill="#ea6a4b" opacity="0.35" />
          <ellipse cx="283" cy="130" rx="6.500" ry="4.500" fill="#ea6a4b" opacity="0.35" />
          <g className="eyes">
            <ellipse cx="249" cy="117" rx="3.500" ry="4.400" fill={INK} /><ellipse cx="275" cy="117" rx="3.500" ry="4.400" fill={INK} />
            <circle className="spark" cx="250.300" cy="115.300" r="1.300" fill="#fff" /><circle className="spark" cx="276.300" cy="115.300" r="1.300" fill="#fff" />
          </g>
          <g className="shut" fill="none" stroke={INK} strokeWidth="2.600" strokeLinecap="round">
            <path d="M244.500 118q4.500 3 9 0M270.500 118q4.500 3 9 0" />
          </g>
          <g className="happy" fill="none" stroke={INK} strokeWidth="2.800" strokeLinecap="round">
            <path d="M244 119q5-7 10 0M270 119q5-7 10 0" />
          </g>
          <g fill="#fff" fillOpacity="0.16" stroke="#6b3f26" strokeWidth="2">
            <circle cx="249" cy="117" r="10.500" /><circle cx="275" cy="117" r="10.500" />
            <path d="M259.500 115.500q2.500-2 5 0M238.500 115l-6-1.500M285.500 115l6-1.500" fill="none" />
          </g>
          <path className="brow l" d="M242 101q7-4 14 0" fill="none" stroke="#857b88" strokeWidth="3.400" strokeLinecap="round" />
          <path className="brow r" d="M268 101q7-4 14 0" fill="none" stroke="#857b88" strokeWidth="3.400" strokeLinecap="round" />
          <path d="M260 126q3 3 6 0" fill="none" stroke={SHADE} strokeWidth="2.400" strokeLinecap="round" />
          <g fill="none" stroke="#7a2e1f" strokeWidth="2.800" strokeLinecap="round">
            <path className="m worry" d="M254 140q8-7 16 0" />
            <path className="m flat" d="M255 138h13" />
            <path className="m hope" d="M253 135q9 8 18 0" />
            <path className="m no" d="M254 139q6-5 15-1" />
            <path className="m glare" d="M250 142q12-10 24 0" strokeWidth="3.600" />
          </g>
          <g className="m joy"><path d="M250 133.500q12 3 24 0-1 13-12 13t-12-13z" fill="#7a2e1f" /><path d="M252.500 134.800q9.500 1.800 19 0l-.8 3q-8.700 1.500-17.400 0z" fill="#fff" /></g>
          <ellipse className="m shock" cx="262" cy="139.500" rx="4.600" ry="5.600" fill="#7a2e1f" />
        </g>
      </g>

      {/* steam, when the bill is far too long */}
      <g className="steam" fill="#fff6e2">
        <path d="M214 104c-8 2-15-3-13-9 2-7 11-7 13-2 5-3 10 3 7 7-1 3-4 4-7 4z" /><path d="M310 104c8 2 15-3 13-9-2-7-11-7-13-2-5-3-10 3-7 7 1 3 4 4 7 4z" />
      </g>

    {/* arms */}
      <g fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path d="M210 184l-20 53M314 184l20 53" stroke={BLOUSE2} strokeWidth="26" />
        <path d="M334 238l-23-46" stroke={SKIN} strokeWidth="16" />
        <path d="M334 238l-8.500-17" stroke="#e0603f" strokeWidth="22" />
        <path d="M334.500 211l-19 9.500" stroke="#ffe0bd" strokeWidth="4" />
      </g>
      <circle cx="311" cy="190" r="10" fill={SKIN} />
      {arm && <FreeArm />}
    </g>
  </>
);

/** Her hands on the top corners of a sheet of paper; the left one lets go when she reaches for the plug. */
const Thumbs = ({ free }: { free?: object }) => (
  <g className="thumbs" strokeLinecap="round">
    <g {...free}>
      <path d="M212 193l12-5" stroke={SHADE} strokeWidth="9" />
      <path d="M212 192l12-5" stroke={SKIN} strokeWidth="8" />
    </g>
    <path d="M312 193l-12-5" stroke={SHADE} strokeWidth="9" />
    <path d="M312 192l-12-5" stroke={SKIN} strokeWidth="8" />
  </g>
);

/** Her with a bill, small, for the pages where someone asks. Decoration: it says nothing the words beside it do not say. */
export function Asker({ mood }: { mood: "worry" | "flat" | "hope" | "look" }) {
  return (
    <span className="asker" data-mood={mood} aria-hidden="true">
      <svg className="room" viewBox="166 42 192 186" focusable="false">
        <Customer />
        <path d="M216 175q0-5 5-5h82q5 0 5 5v80h-92z" fill={PAPERC} />
        <rect x="229" y="181" width="66" height="20" rx="5" fill="#d9ceb8" />
        <rect x="229" y="179" width="66" height="19" rx="5" fill="#fffdf6" />
        <rect x="235" y="190" width="54" height="4" rx="2" fill="#27463f" />
        {[210, 221].map((y) => (
          <g key={y}>
            <rect x="225" y={y} width="42" height="4" rx="2" fill="#dccba6" />
            <rect x="285" y={y} width="14" height="4" rx="2" fill="#c7b288" />
          </g>
        ))}
        <Thumbs />
      </svg>
    </span>
  );
}

export default function Room({ opening, n, cash }: { opening: number; n: number; cash: boolean }) {
  const p = pose(opening);
  const part = (name: string) => ({ "data-p": name, style: p[name] });
  return (
    <svg className="room" viewBox="0 5 375 334" aria-hidden="true" focusable="false">
      <defs>
        <radialGradient id="glow" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#ffcf6b" stopOpacity="0.55" />
          <stop offset="0.5" stopColor="#ffb84a" stopOpacity="0.18" />
          <stop offset="1" stopColor="#ffb84a" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="dusk" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#27366b" />
          <stop offset="0.55" stopColor="#8a4f7d" />
          <stop offset="1" stopColor="#f39a55" />
        </linearGradient>
        <clipPath id="below"><rect x="200" y="172" width="124" height="240" /></clipPath>
        <clipPath id="half1"><rect x="108" y="130" width="40" height="70" /></clipPath>
        <clipPath id="half2"><rect x="68" y="130" width="40" height="70" /></clipPath>
        <clipPath id="disc"><rect x="27" y="153" width="34" height="11" rx="2" /></clipPath>
      </defs>

      {/* wall */}
      <circle cx="376" cy="168" r="212" fill="url(#glow)" />
      <rect x="-2400" y="226" width="5200" height="80" fill="#0f463e" />
      <rect x="-2400" y="222" width="5200" height="5" fill="#1d6a5d" />

      {/* window, evening outside */}
      <g>
        <rect x="312" y="54" width="112" height="126" rx="5" fill="#f3e6cd" />
        <rect x="319" y="61" width="98" height="112" fill="url(#dusk)" />
        <path d="M319 173v-22l16-12 17 12v-8h22v10l15-9 28 13v16z" fill="#1d2148" />
        <rect x="329" y="154" width="7" height="8" fill="#ffc233" />
        <rect x="358" y="152" width="6" height="7" fill="#ffc233" />
        <rect x="365" y="61" width="6" height="112" fill="#f3e6cd" />
        {[79, 97, 115, 133].map((y) => (
          <rect key={y} x="319" y={y} width="98" height="1.6" fill="#f3e6cd" opacity="0.55" />
        ))}
        <rect x="306" y="178" width="124" height="7" rx="3" fill="#fffaf0" />
      </g>

      {/* a standing lamp, seen on wide screens */}
      <g>
        <circle cx="486" cy="112" r="120" fill="url(#glow)" />
        <rect x="483" y="120" width="6" height="184" fill={WOOD} />
        <path d="M462 78h48l14 48h-76z" fill="#ffd77f" />
        <path d="M448 126h76v5h-76z" fill="#f0b23c" />
      </g>

      {/* air conditioner */}
      <g>
        <path d="M22 50V152" stroke="#e9dfc9" strokeWidth="5" />
        <g className="blow">
          <g {...part("wind")} className="wind">
            {[46, 72, 98, 124].map((x, k) => (
              <path key={x} className={`gust g${k}`} d={`M${x} 66c-9 11 9 17 0 29s9 17 0 29`} fill="none" stroke="#bfeee2" strokeWidth="4.5" strokeLinecap="round" />
            ))}
          </g>
        </g>
        <rect x="12" y="12" width="142" height="46" rx="10" fill="#d9ceb8" />
        <rect x="12" y="10" width="142" height="44" rx="10" fill="#fffaf0" />
        <path d="M12 34h142" stroke="#e6dcc7" strokeWidth="2" />
        <rect x="24" y="41" width="118" height="9" rx="4" fill="#27463f" />
        <g {...part("flap")} className="flap">
          <rect x="23" y="40" width="120" height="11" rx="4" fill="#efe5d1" />
        </g>
        <circle cx="140" cy="24" r="3" fill="#3ccf91" />
      </g>

      {/* calendar */}
      <g>
        <path d="M185 60v8" stroke="#e9dfc9" strokeWidth="2" />
        <rect x="163" y="79" width="48" height="50" rx="3" fill="#0b332d" opacity="0.35" />
        <Leaf n={n} />
        {n > 0 && (
          <g className="leaf" key={n}>
            <Leaf n={n - 1} />
          </g>
        )}
        <rect x="159" y="67" width="52" height="11" rx="3" fill="#ffc233" />
      </g>

      {/* clock: the swept part is how long it ran */}
      <g>
        <circle cx="108" cy="166" r="27" fill="#0b332d" opacity="0.3" />
        <circle cx="108" cy="164" r="27" fill={WOOD} />
        <circle cx="108" cy="164" r="22.5" fill={PAPERC} />
        <g clipPath="url(#half1)"><path {...part("pie1")} className="pie" d="M108 164v-22.5a22.5 22.5 0 0 0 0 45z" fill="#ffc233" /></g>
        <g clipPath="url(#half2)"><path {...part("pie2")} className="pie" d="M108 164v-22.5a22.5 22.5 0 0 1 0 45z" fill="#ffc233" /></g>
        {[0, 90, 180, 270].map((r) => (
          <path key={r} d="M108 144.500v3.500" stroke={INK} strokeWidth="2" strokeLinecap="round" transform={`rotate(${r} 108 164)`} />
        ))}
        <path {...part("minute")} className="hand" d="M108 164v-17" stroke={INK} strokeWidth="2.2" strokeLinecap="round" />
        <path {...part("hour")} className="hand" d="M108 164v-11" stroke={INK} strokeWidth="3.6" strokeLinecap="round" />
        <circle cx="108" cy="164" r="2.6" fill={INK} />
      </g>

      {/* meter with a turning disc, and the socket under it */}
      <g>
        <rect x="16" y="146" width="56" height="78" rx="8" fill="#d9ceb8" />
        <rect x="16" y="144" width="56" height="78" rx="8" fill="#fffaf0" />
        <rect x="27" y="153" width="34" height="11" rx="2" fill="#27463f" />
        <g clipPath="url(#disc)">
          <rect x="27" y="157.500" width="34" height="3" fill="#cfd8d4" />
          <g className="spin"><rect x="-8" y="156" width="8" height="6" fill="#ea6a4b" /><rect x="34" y="156" width="8" height="6" fill="#ea6a4b" /></g>
        </g>
        <rect x="25" y="172" width="38" height="42" rx="5" fill="#eadfc9" />
        <rect x="41" y="179" width="6" height="10" rx="1.500" fill="#27463f" />
        <rect x="31" y="196" width="10" height="5.500" rx="1.500" fill="#27463f" />
        <rect x="47" y="196" width="10" height="5.500" rx="1.500" fill="#27463f" />
      </g>

      <Customer arm={false} />

      {/* table and a glass of tea */}
      <g>
        <rect x="-2400" y="302" width="5200" height="40" fill="#d08a4a" />
        <rect x="-2400" y="302" width="5200" height="4" fill="#e6a768" />
        <rect x="-2400" y="333" width="5200" height="9" fill="#a5642f" />
        <ellipse cx="346" cy="318" rx="20" ry="4.500" fill="#a5642f" opacity="0.6" />
        <path d="M332 282h28l-3 35q-11 3-22 0z" fill="#fff" opacity="0.35" />
        <path d="M333.500 290h25l-2.300 25.500q-10 2.500-20.400 0z" fill="#c8703a" />
        <ellipse cx="346" cy="290" rx="12.500" ry="2.600" fill="#eec193" />
        <path d="M360 289q10 1 8 10t-10 8" fill="none" stroke="#fff" strokeOpacity="0.5" strokeWidth="3.500" />
      </g>

      {/* the seller's hand with the plug, and her free hand that wants it */}
      <g className="offer">
        <g className="grip back">
          <path d="M92 352l3-52h36l3 52z" fill="#8f5a38" />
          <path d="M84 322h58l5 40H79z" fill="#fffaf0" />
          <path d="M82 332h62l9 150H73z" fill="#1d3470" />
          <rect x="85" y="248" width="56" height="58" rx="20" fill="#8f5a38" />
        </g>
        <g {...part("plug")} className="plug">
          <g className="pins" fill="#d9ceb8"><rect x="109" y="210" width="7" height="14" rx="1.500" /><rect x="97" y="214" width="8" height="10" rx="1.500" /><rect x="120" y="214" width="8" height="10" rx="1.500" /></g>
          <rect x="90" y="222" width="45" height="54" rx="9" fill="#e0a21c" />
          <rect x="90" y="220" width="45" height="54" rx="9" fill="#ffc233" />
          <path d="M115 238l-9 12h7l-2 9 9-12h-7z" fill="#fffaf0" />
          <circle cx="112.500" cy="229" r="3.400" fill="#8a6410" />
          {/* what sellers of such plugs say: the tag alone tells what this plug claims to be */}
          <g className="tag" transform="translate(1 5) rotate(-7 54 250)">
            <path d="M80 238q11-12 31-14" fill="none" stroke="#fffaf0" strokeWidth="1.800" />
            <path d="M24 226h52l10 12v26q0 6-6 6H24q-6 0-6-6v-32q0-6 6-6z" fill="#fffaf0" />
            <circle cx="77.500" cy="237" r="2.600" fill="#14564c" />
            <text x="48" y="243" textAnchor="middle" className="saves">SAVES</text>
            <text x="50" y="264" textAnchor="middle" className="claim">30%</text>
          </g>
        </g>
      </g>
      <FreeArm {...part("reach")} />

      {/* the bill: this air conditioner only, as long as the electricity it used */}
      <g className="bill">
        <g clipPath="url(#below)">
          <g {...part("paper")} className="paper">
            <rect x="216" y="172" width="92" height={PAPER} fill={PAPERC} />
            {Array.from({ length: 14 }, (_, k) => {
              const y = 172 + PAPER - 20 - k * 13;
              return (
                <g key={k}>
                  <rect x="225" y={y} width={[40, 32, 46, 36][k % 4]} height="4" rx="2" fill="#dccba6" />
                  <rect x="285" y={y} width="14" height="4" rx="2" fill="#c7b288" />
                </g>
              );
            })}
            <rect x="213" y={172 + PAPER - 7} width="98" height="9" rx="4.500" fill="#e9d9b5" />
            <rect x="213" y={172 + PAPER - 7} width="98" height="4" rx="2" fill="#fffdf6" />
          </g>
        </g>
        <path d="M216 175q0-5 5-5h82q5 0 5 5v38h-92z" fill={PAPERC} />
        <rect x="216" y="211" width="92" height="1.500" fill="#dccba6" />
        <text x="230" y="191" className="billhead"><tspan x="230">One air</tspan> <tspan x="230" dy="14">conditioner</tspan></text>
        <Thumbs free={part("thumb")} />
      </g>

      {/* the money, and the seller's other hand that takes it */}
      {cash && (
        <>
          <g className="take" fill="#8f5a38">
            <path d="M136 372l3-46h42l3 46z" />
            <rect x="133" y="296" width="54" height="44" rx="16" />
            {[137, 149.500, 162, 174.500].map((x) => (
              <rect key={x} x={x} y="277" width="11" height="26" rx="5.500" stroke="#6f4226" strokeWidth="1.600" fill="#a0683f" />
            ))}
          </g>
          <g className="cash">
            <rect x="129" y="284" width="62" height="31" rx="3" fill="#6fae7b" transform="rotate(-7 160 299)" />
            <rect x="129" y="284" width="62" height="31" rx="3" fill="#8fcf98" />
            <rect x="133" y="288" width="54" height="23" rx="2" fill="none" stroke="#5e9c6b" strokeWidth="1.500" />
            <text x="160" y="305" textAnchor="middle" className="notes">RM200</text>
          </g>
          <g className="take">
            <rect x="121" y="308" width="38" height="14" rx="7" transform="rotate(-24 140 315)" stroke="#6f4226" strokeWidth="1.600" fill="#a0683f" />
            <path d="M129 331h62l3 60h-68z" fill="#fffaf0" />
            <path d="M128 339h64l3 60h-70z" fill="#1d3470" />
          </g>
        </>
      )}

      {/* the seller's fingers around the plug */}
      <g className="offer">
        <g className="grip front" stroke="#6f4226" strokeWidth="1.600" fill="#a0683f">
          <rect x="118" y="244" width="29" height="13.500" rx="6.700" />
          <rect x="115" y="257" width="32" height="13.500" rx="6.700" />
          <rect x="116" y="270" width="30" height="13.500" rx="6.700" />
          <rect x="119" y="283" width="25" height="12.500" rx="6.200" />
          <rect x="78" y="254" width="32" height="14" rx="7" transform="rotate(-32 94 261)" />
        </g>
      </g>
    </svg>
  );
}
