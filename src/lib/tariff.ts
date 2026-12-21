// Malaysian domestic electricity tariffs, from official sources (checked 21 Dec 2026).
// Deterministic code only: the LLM is never asked to compute money.
//
// SEB (Sarawak Energy) Tariff D, domestic:
//   Rate table hosted by the Energy Commission (Sarawak Energy's own site was under maintenance):
//   https://myenergystats.st.gov.my/documents/d/guest/tariffs-sarawak-energy
//   "For 1 to N units per month": the WHOLE month is charged at the rate of the band the
//   monthly total falls in (not progressive). Minimum monthly charge RM5.
//   SST 8 % on the part above 600 kWh (confirmed by the Sarawak Premier, 4 Mar 2024).
//   2026: 25 % discount on Tariff D bills for April–December usage; 2027 Budget extends it
//   to January–December 2027. Whether it is applied before or after SST is not published;
//   we apply it to the whole bill and say so.
//
// TNB (Peninsular Malaysia) domestic, from 1 July 2025:
//   https://www.mytnb.com.my/tariff/index.html?lang=en and the official rate schedule
//   https://www.mytnb.com.my/tariff/PDF/jadual-tarif-elektrik-terkini-2-julai-2025.pdf
//   Formula checked against the published example: 1,200 kWh in April 2026 = RM567.95.

// Flat rate (room sub-meter): many renters, students included, are billed by the landlord
//   from a room sub-meter at one flat price per kWh. SEB/TNB bands do not apply to them.

export type TariffId = "seb-d" | "tnb-2025" | "flat";

export const TARIFF_LABEL: Record<TariffId, string> = {
  "seb-d": "SEB Tariff D (Sarawak)",
  "tnb-2025": "TNB 2025 (Peninsular)",
  flat: "Flat rate from the landlord (room sub-meter)",
};

export interface BillLine {
  label: string;
  rm: number;
}

export interface Bill {
  tariff: TariffId;
  kwh: number;
  totalRm: number;
  /** Average price of every kWh on this bill. */
  averageSenPerKwh: number;
  lines: BillLine[];
  /** Plain-language notes on rules that changed the bill (bands, waivers). */
  notes: string[];
}

export interface TariffOptions {
  /** SEB only: apply the 2026/2027 Sarawak 25 % domestic discount (default true). */
  sarawakDiscount?: boolean;
  /** TNB only: AFA in sen/kWh (December 2026 = +3.79). */
  afaSen?: number;
  /** TNB only: kWh up to which AFA, the retail charge and SST are waived (600; 800 for Sep–Dec 2026). */
  tnbProtectionKwh?: number;
  /** Flat only: price per kWh in sen (e.g. 35). */
  flatSen?: number;
}

const r2 = (v: number) => Math.round(v * 100) / 100;

// ---------- SEB Tariff D ----------

export const SEB_BANDS: { upTo: number; sen: number }[] = [
  { upTo: 150, sen: 18 },
  { upTo: 200, sen: 22 },
  { upTo: 300, sen: 25 },
  { upTo: 400, sen: 27 },
  { upTo: 500, sen: 29.5 },
  { upTo: 700, sen: 30 },
  { upTo: 800, sen: 30.5 },
  { upTo: 1300, sen: 31 },
  { upTo: Infinity, sen: 31.5 },
];
export const SEB_MIN_CHARGE_RM = 5;
export const SEB_SST_FREE_KWH = 600;

export function sebBand(kwh: number): { upTo: number; sen: number; from: number } {
  let from = 0;
  for (const b of SEB_BANDS) {
    if (kwh <= b.upTo) return { ...b, from };
    from = b.upTo;
  }
  return { ...SEB_BANDS[SEB_BANDS.length - 1], from };
}

export function sebBill(kwhRaw: number, opts: TariffOptions = {}): Bill {
  const kwh = Math.max(0, kwhRaw);
  const band = sebBand(kwh);
  const energyRm = (kwh * band.sen) / 100;
  const lines: BillLine[] = [{ label: `${r2(kwh)} kWh × ${band.sen} sen (all units, band ${band.from + 1}–${band.upTo === Infinity ? "∞" : band.upTo} kWh)`, rm: r2(energyRm) }];
  const notes = [`The whole month is charged at ${band.sen} sen because the total falls in the ${band.from + 1}–${band.upTo === Infinity ? "above" : band.upTo} kWh band.`];
  let total = Math.max(energyRm, SEB_MIN_CHARGE_RM);
  if (energyRm < SEB_MIN_CHARGE_RM) lines.push({ label: "Minimum monthly charge applies", rm: r2(SEB_MIN_CHARGE_RM - energyRm) });
  if (kwh > SEB_SST_FREE_KWH) {
    const sst = ((kwh - SEB_SST_FREE_KWH) * band.sen * 0.08) / 100;
    lines.push({ label: `SST 8% on the ${r2(kwh - SEB_SST_FREE_KWH)} kWh above 600`, rm: r2(sst) });
    total += sst;
  }
  if (opts.sarawakDiscount ?? true) {
    const disc = total * 0.25;
    lines.push({ label: "Sarawak 25% domestic discount (2026–2027)", rm: -r2(disc) });
    total -= disc;
    notes.push("Includes the 25% Sarawak domestic discount; whether it is taken before or after SST is not published.");
  }
  return { tariff: "seb-d", kwh: r2(kwh), totalRm: r2(total), averageSenPerKwh: kwh > 0 ? r2((total / kwh) * 100) : 0, lines, notes };
}

// ---------- TNB 2025 (non-ToU) ----------

export const TNB_EEI: { upTo: number; sen: number }[] = [
  { upTo: 200, sen: 25 }, { upTo: 250, sen: 24.5 }, { upTo: 300, sen: 22.5 }, { upTo: 350, sen: 21 },
  { upTo: 400, sen: 17 }, { upTo: 450, sen: 14.5 }, { upTo: 500, sen: 12 }, { upTo: 550, sen: 10.5 },
  { upTo: 600, sen: 9 }, { upTo: 650, sen: 7.5 }, { upTo: 700, sen: 5.5 }, { upTo: 750, sen: 4.5 },
  { upTo: 800, sen: 4 }, { upTo: 850, sen: 2.5 }, { upTo: 900, sen: 1 }, { upTo: 1000, sen: 0.5 },
];

export function tnbBill(kwhRaw: number, opts: TariffOptions = {}): Bill {
  const kwh = Math.max(0, kwhRaw);
  const afaSen = opts.afaSen ?? 3.79;
  const protection = opts.tnbProtectionKwh ?? 600;
  const energySen = kwh <= 1500 ? 27.03 : 37.03;
  const energy = (kwh * energySen) / 100;
  const capacity = (kwh * 4.55) / 100;
  const network = (kwh * 12.85) / 100;
  const eeiSen = kwh === 0 ? 0 : (TNB_EEI.find((b) => kwh <= b.upTo)?.sen ?? 0);
  const eei = (kwh * eeiSen) / 100;
  const over = kwh > protection;
  const afa = over ? (kwh * afaSen) / 100 : 0;
  const retail = over ? 10 : 0;
  const base = energy + afa + capacity + network - eei;
  const sst = over ? (((kwh - protection) / kwh) * base + retail) * 0.08 : 0;
  const kwtbb = kwh > 300 ? (energy + capacity + network - eei) * 0.016 : 0;
  const total = base + retail + sst + kwtbb;
  const lines: BillLine[] = [
    { label: `Energy ${r2(kwh)} kWh × ${energySen} sen`, rm: r2(energy) },
    { label: `Capacity × 4.55 sen`, rm: r2(capacity) },
    { label: `Network × 12.85 sen`, rm: r2(network) },
  ];
  if (afa !== 0) lines.push({ label: `AFA × ${afaSen} sen`, rm: r2(afa) });
  if (retail) lines.push({ label: "Retail charge", rm: retail });
  if (eei) lines.push({ label: `Energy Efficiency Incentive −${eeiSen} sen`, rm: -r2(eei) });
  if (sst) lines.push({ label: `SST 8% on use above ${protection} kWh`, rm: r2(sst) });
  if (kwtbb) lines.push({ label: "KWTBB 1.6%", rm: r2(kwtbb) });
  const notes = over ? [] : [`AFA, retail charge and SST are waived up to ${protection} kWh.`];
  return { tariff: "tnb-2025", kwh: r2(kwh), totalRm: r2(total), averageSenPerKwh: kwh > 0 ? r2((total / kwh) * 100) : 0, lines, notes };
}

// ---------- Flat rate (room sub-meter) ----------

export function flatBill(kwhRaw: number, opts: TariffOptions = {}): Bill {
  const kwh = Math.max(0, kwhRaw);
  const sen = opts.flatSen ?? 35;
  const total = (kwh * sen) / 100;
  return {
    tariff: "flat",
    kwh: r2(kwh),
    totalRm: r2(total),
    averageSenPerKwh: sen,
    lines: [{ label: `${r2(kwh)} kWh × ${sen} sen (flat rate from the landlord)`, rm: r2(total) }],
    notes: [`Billed by the landlord from a room sub-meter at a flat ${sen} sen/kWh, so every kWh saved is worth exactly ${sen} sen; utility bands do not apply.`],
  };
}

export function bill(tariff: TariffId, kwh: number, opts: TariffOptions = {}): Bill {
  return tariff === "seb-d" ? sebBill(kwh, opts) : tariff === "tnb-2025" ? tnbBill(kwh, opts) : flatBill(kwh, opts);
}

export interface SavingValue {
  monthKwhBefore: number;
  monthKwhAfter: number;
  billBefore: Bill;
  billAfter: Bill;
  savedRm: number;
  /** What each saved kWh is really worth on this bill (can exceed the unit price at a band edge). */
  effectiveSenPerSavedKwh: number;
  /** True when the saving moves the SEB bill into a cheaper band for ALL units. */
  crossesBand: boolean;
}

/**
 * Value of saving `savedKwh` in a month whose bill would otherwise be `monthKwh`.
 * Uses the full bill before and after, so band edges, waivers and taxes are included.
 */
export function savingValue(tariff: TariffId, monthKwh: number, savedKwh: number, opts: TariffOptions = {}): SavingValue {
  const after = Math.max(0, monthKwh - savedKwh);
  const b0 = bill(tariff, monthKwh, opts);
  const b1 = bill(tariff, after, opts);
  const savedRm = r2(b0.totalRm - b1.totalRm);
  const crossesBand = tariff === "seb-d" && sebBand(monthKwh).sen !== sebBand(after).sen;
  return {
    monthKwhBefore: r2(monthKwh),
    monthKwhAfter: r2(after),
    billBefore: b0,
    billAfter: b1,
    savedRm,
    effectiveSenPerSavedKwh: savedKwh > 0 ? r2((savedRm / savedKwh) * 100) : 0,
    crossesBand,
  };
}

/** For SEB: how many kWh less this month would drop every unit into the cheaper band below. */
export function sebKwhToLowerBand(monthKwh: number): { kwh: number; toSen: number } | null {
  const band = sebBand(monthKwh);
  if (band.from === 0) return null;
  const lower = sebBand(band.from);
  if (lower.sen === band.sen) return null;
  return { kwh: r2(monthKwh - band.from), toSen: lower.sen };
}
