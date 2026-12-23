import type { Metadata } from "next";
import TryIt from "@/components/TryIt";
import { loadMeterData } from "@/lib/data";
import { loadEarlier } from "@/lib/earlier";
import { loadSwitch } from "@/lib/switchData";
import { getState } from "@/lib/state";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Try JimatProof on your own meter data" };

export default function Page() {
  const { files } = loadMeterData({ includePrivate: false });
  const landlord = getState().facts.billing.landlord;
  return <TryIt sampleDays={files.filter((f) => f.published).map((f) => f.day)} earlier={loadEarlier()} switchTest={loadSwitch()} landlordRm={landlord ? [landlord.applianceMonthRmMin, landlord.applianceMonthRmMax] : null} />;
}
