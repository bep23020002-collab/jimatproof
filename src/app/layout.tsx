import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "JimatProof — an energy agent that proves its savings",
  description:
    "An AI agent on a real GridGuard power meter in Sarawak: it proposes one change, then proves with the owner's own readings whether it saved money.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
