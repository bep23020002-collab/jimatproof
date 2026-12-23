import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "JimatProof: real energy saving, or just luck?",
  description:
    "An AI agent on a real GridGuard power meter on a shared air conditioner in Sarawak: it identifies the appliance, checks people against the meter, proposes one change and verifies it with a tested verifier.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
