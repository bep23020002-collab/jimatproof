import type { ReactNode } from "react";
import localFont from "next/font/local";
import "@/app/look.css";

// Geist, SIL Open Font License (src/app/fonts/OFL.txt).
const face = localFont({ src: "../app/fonts/geist-latin.woff2", weight: "100 900", variable: "--face", display: "swap" });

// Our own hand lettering, drawn stroke by stroke for this project; Geist fills in any sign it does not have.
const letters = localFont({ src: "../app/fonts/jimat-hand.woff", variable: "--letters", display: "swap", adjustFontFallback: false });

/** The look shared by the front page, /try and /details. */
export default function Look({ page, children }: { page?: string; children: ReactNode }) {
  return <div className={`look ${page ?? ""} ${face.variable} ${letters.variable}`}>{children}</div>;
}
