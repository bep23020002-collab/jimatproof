// How the front-page game deals its paper slips, three at a time. The numbers and the clues are real (data/seller-game.json); which
// slips meet in one hand is arranged, so that the rule can be learned: days when the air conditioner ran less used less. The first hand
// cannot sell, every later hand holds a sale, and the only slip in a hand that "ran less" is always the best one. Stated on /details.

export interface SellerGame {
  /** How much less the total was, in whole percent; minus means more. Sorted by size, no dates. */
  threeDays: number[];
  /** For each of them: how much longer the air conditioner ran, in fifths of the longest 3 days; minus means it ran less. */
  ran: number[];
}
export interface Slip {
  /** Place in the list: two comparisons can have the same number. */
  id: number;
  pct: number;
  ran: number;
}

export const shuffle = <T,>(xs: T[], rnd: () => number = Math.random): T[] => {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

/**
 * Every hand of one round, until the slips that sell run out; no slip comes twice. The number the game opens on is not dealt.
 * Hand 1: ran less but not enough, no change, ran longer. After that: one that sells, no change, ran longer. The two that ran least
 * come right after the first of these. A later round (a player who never learns) is dealt again without the first hand.
 */
export function deal({ threeDays, ran }: SellerGame, buys: number, later = false, rnd: () => number = Math.random): Slip[][] {
  const all = threeDays.map((pct, id): Slip => ({ id, pct, ran: ran[id] })).slice(1);
  const mix = (keep: (s: Slip) => boolean) => shuffle(all.filter(keep), rnd);
  const sells = (s: Slip) => s.pct >= buys;
  const [first, ...rest] = mix((s) => s.ran === -1 && sells(s));
  const best = [first, ...mix((s) => s.ran < -1 && sells(s)), ...rest];
  const almost = mix((s) => s.ran < 0 && !sells(s));
  const longer = mix((s) => s.ran > 0);
  // One slip sells although nothing changed in the running time. It waits until the first hand is over, and it comes while there
  // is still a longer bar on the table: the longest bar must never sell.
  const same = mix((s) => s.ran === 0 && !sells(s));
  for (const odd of mix((s) => s.ran === 0 && sells(s))) same.splice(1 + Math.floor(rnd() * (longer.length - 1)), 0, odd);
  const lead = later ? best : [almost[0], ...best];
  return lead.map((s) => shuffle([s, same.shift()!, longer.shift() ?? same.shift()!], rnd));
}

/** What a screen reader says for the two bars on a slip. */
export const clue = (ran: number) => (ran < 0 ? "AC ran less" : ran > 0 ? "AC ran longer" : "AC ran about the same");
