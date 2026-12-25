import type { Metadata, Viewport } from "next";
import "./globals.css";

const title = "This “power-saving” plug does nothing. Can you sell it?";
const description =
  "Play the seller, then let JimatProof check you against real meter readings from one air conditioner. It says so when it cannot judge.";

export const metadata: Metadata = {
  metadataBase: new URL("https://jimatproof.vercel.app"),
  title: "JimatProof: real saving, or luck?",
  description,
  openGraph: { title, description, url: "/", siteName: "JimatProof", type: "website", images: [{ url: "/og.png", width: 1200, height: 630, alt: "AI-drawn picture: a woman frowns at a long electricity bill for one air conditioner while a hand holds out a plug with a tag: saves 30%." }] },
  twitter: { card: "summary_large_image", title, description, images: ["/og.png"] },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
