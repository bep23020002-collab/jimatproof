// Who and what stands where in the painted scene. Plain numbers, no drawing: the moving stage (play.ts) and the still
// pictures behind it (Room.tsx) read the same places. Scene units: the painting is 1024 wide and 1064 high.

export const WIDE = 1024;
export const HIGH = 1064;
/** The back edge of the table: she is behind it, her hands lie on it. */
export const TABLE = 948;

export type PoseName = "worry" | "glare" | "no" | "flat" | "hope" | "joy" | "shock";
export type Box = [x: number, y: number, w: number, h: number];

/** The part of the original drawing (1024 x 1536) that each picture holds. */
export const HER: Box = [0, 480, 1024, 1000];
export const ARM: Box = [0, 0, 1350, 820];
export const OPEN_HAND: Box = [0, 160, 1350, 660];
/** From a drawing of her to the scene. */
export const HER_AT = { k: 0.86, x: 150, y: -227.8 };
export const ARM_K = 0.3;
export const ARM_Y = 436;
/** Where the seller's arm starts: offered, held back while she reaches, open hand, and gone. */
export const ARM_X = { offer: -70, tease: -172, open: -116, gone: -520 };

export interface Eye { x: number; y: number; w: number; h: number; tilt: number }
export interface Pose {
  eyes: [Eye, Eye];
  /** Middle, radius and turning point of the head. */
  head: { x: number; y: number; rx: number; ry: number; px: number; py: number };
  /** The hand that is not holding the bill. */
  hand: { x: number; y: number; r: number; px: number; py: number };
  brows: [number, number, number, number];
  /** Left of this line her arm lies on the table, not behind it. */
  front: number;
  /** She can blink. */
  blinks: boolean;
}
const eye = (x: number, y: number, w: number, h: number, deg: number): Eye => ({ x, y, w, h, tilt: (deg * Math.PI) / 180 });
export const POSES: Record<PoseName, Pose> = {
  worry: { eyes: [eye(558, 726, 29, 13, 25), eye(660, 755, 27, 12, 14)], head: { x: 650, y: 720, rx: 262, ry: 285, px: 590, py: 960 }, hand: { x: 420, y: 1390, r: 150, px: 300, py: 1400 }, brows: [565, 685, 668, 722], front: 534, blinks: true },
  glare: { eyes: [eye(549, 828, 29, 14.5, 12), eye(667, 833, 29, 15, -10)], head: { x: 606, y: 800, rx: 262, ry: 285, px: 600, py: 1050 }, hand: { x: 400, y: 1370, r: 160, px: 200, py: 1380 }, brows: [552, 795, 672, 800], front: 480, blinks: true },
  no: { eyes: [eye(548, 697, 26, 6, 5), eye(650, 711, 29, 7, 10)], head: { x: 640, y: 712, rx: 262, ry: 285, px: 590, py: 960 }, hand: { x: 375, y: 1170, r: 175, px: 290, py: 1330 }, brows: [558, 632, 665, 642], front: 340, blinks: true },
  flat: { eyes: [eye(376, 757, 26, 15, 28), eye(473, 800, 27, 11, 13)], head: { x: 480, y: 770, rx: 262, ry: 285, px: 490, py: 1010 }, hand: { x: 150, y: 1390, r: 160, px: 200, py: 1290 }, brows: [385, 700, 482, 770], front: 282, blinks: true },
  hope: { eyes: [eye(534, 725, 27, 19, 22), eye(637, 761, 28, 18, 10)], head: { x: 630, y: 722, rx: 262, ry: 285, px: 580, py: 960 }, hand: { x: 140, y: 860, r: 210, px: 260, py: 960 }, brows: [548, 662, 662, 700], front: 0, blinks: true },
  joy: { eyes: [eye(552, 692, 28, 10, 15), eye(650, 725, 28, 10, 15)], head: { x: 640, y: 712, rx: 262, ry: 285, px: 590, py: 960 }, hand: { x: 210, y: 850, r: 210, px: 170, py: 1060 }, brows: [560, 655, 670, 690], front: 0, blinks: false },
  shock: { eyes: [eye(556, 697, 24, 22, 10), eye(653, 722, 26, 22, 8)], head: { x: 640, y: 712, rx: 262, ry: 285, px: 590, py: 960 }, hand: { x: 210, y: 850, r: 210, px: 170, py: 1060 }, brows: [565, 630, 672, 655], front: 0, blinks: true },
};
/** The hand that holds the bill is drawn the same in every pose. */
export const HOLDS = { x: 905, y: 870, rx: 100, ry: 190, clip: [812, 745, 1012, 934] as const };

/** The bill hangs from her fingers. Its length is the electricity those three days used: this long for the same as before. */
export const BILL_TOP = [818, 474] as const;
export const BILL = 296;
export const billLength = (p: number) => ((100 - p) / 100) * BILL;
/** Paper gets wider toward you. */
export const billWidth = (s: number) => Math.min(262, 144 + 0.23 * s);
/** Which way the paper goes after s units: down from her hand, along the table, over its edge. In radians, 90 degrees is down. */
const step = (a: number, b: number, s: number) => { const t = Math.min(1, Math.max(0, (s - a) / (b - a))); return t * t * (3 - 2 * t); };
export const billTurn = (s: number) => ((96 + 7 * step(0, 300, s) + 44 * step(455, 590, s) - 40 * step(690, 790, s)) * Math.PI) / 180;

/** The seller's big tag hangs on a string: from the plug in his hand, or from the plug in hers. */
export const TAG = { w: 158, h: 202, ring: [81, 26] as const };
export const TAG_HIS = [291, 616] as const;
export const TAG_HERS = [378, 534] as const;
export const NOTE = { w: 178, h: 80 };
export const PALM = [190, 560] as const;
export const MUG: Box = [25, 824, 200, 216];

/** From here on she buys: 20% less or better, the same for every number and every game. Stated on /details. */
export const BUYS = 20;
/** How far she reaches, 0 to 1: nothing for a clearly higher bill, almost there just below the limit, and she has it from the limit on. */
export const reach = (p: number) => (p >= BUYS ? 1 : p > BUYS - 1 ? 0.8 + (p - BUYS + 1) * 0.2 : 0.8 * Math.max(0, (p + 15) / (BUYS + 14)));

/** Which drawing of her goes with what she thinks of the number. "look" keeps the one she has. */
export const POSE_FOR: Record<string, PoseName | undefined> = { worry: "worry", flat: "flat", hope: "hope", no: "no", glare: "glare", joy: "joy", shock: "shock" };
export const pic = (name: string) => `/art/${name}.webp`;
