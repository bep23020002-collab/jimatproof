import localFont from "next/font/local";
import Home from "@/components/Home";
import { geminiConfigured } from "@/lib/agent/gemini";
import { loadEarlier } from "@/lib/earlier";
import { exampleRun } from "@/lib/tryStore";
import game from "../../data/seller-game.json";
import "./home.css";

// Geist, SIL Open Font License (fonts/OFL.txt).
const face = localFont({ src: "./fonts/geist-latin.woff2", weight: "100 900", variable: "--face", display: "swap" });

export const dynamic = "force-dynamic";

export default function Page() {
  const e = loadEarlier()!;
  const w = e.audit.totals.rows.find((r) => r.days === 7)!;
  return (
    <div className={face.variable}>
      <Home game={game} days={e.days.total} week={{ comparisons: w.comparisons, total: w.plainFalse, jimatproof: w.checkerFalse }} run={exampleRun()} aiOn={geminiConfigured()} />
    </div>
  );
}
