import type { Metadata } from "next";
import TryIt from "@/components/TryIt";
import { loadMeterData } from "@/lib/data";
import { loadEarlier } from "@/lib/earlier";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Try JimatProof on your own meter data" };

export default function Page() {
  const { files } = loadMeterData({ includePrivate: false });
  return <TryIt sampleDays={files.filter((f) => f.published).map((f) => f.day)} earlier={loadEarlier()} />;
}
