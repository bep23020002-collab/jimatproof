// The five class rounds (shown on /details) for the ESP32 display in firmware/verdict_display. Percentages only.
import { NextResponse } from "next/server";
import { loadEarlier } from "@/lib/earlier";

export const dynamic = "force-dynamic";

export function GET() {
  const e = loadEarlier();
  if (!e) return NextResponse.json({ error: "No summary." }, { status: 404 });
  return NextResponse.json({
    rounds: e.rounds.map((r) => ({
      days: r.days,
      total: r.plainPct,
      real: r.truth === "cut",
      use: r.usePct === null ? null : Math.round(r.usePct),
      luck: r.p === null ? null : r.p < 0.01 ? 1 : Math.round(r.p * 100),
    })),
  });
}
