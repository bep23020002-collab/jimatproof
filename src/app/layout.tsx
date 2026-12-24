import type { Metadata, Viewport } from "next";
import "./globals.css";

const title = "“It used 46% less electricity.” Real saving, or luck?";
const description =
  "Five real comparisons from one air conditioner's power meter. Guess which are savings. JimatProof is an AI agent on a real power meter that does not call luck a saving, and says so when it cannot judge.";

export const metadata: Metadata = {
  metadataBase: new URL("https://jimatproof.vercel.app"),
  title: "JimatProof: real saving, or luck?",
  description,
  openGraph: { title, description, url: "/", siteName: "JimatProof", type: "website", images: [{ url: "/og.png", width: 1200, height: 630 }] },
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
