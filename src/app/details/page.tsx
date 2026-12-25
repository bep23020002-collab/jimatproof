import type { Metadata } from "next";
import Dashboard from "@/components/Dashboard";
import { getState } from "@/lib/state";
import { exampleRun } from "@/lib/tryStore";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "JimatProof: details and evidence" };

export default function Page() {
  return <Dashboard state={getState()} run={exampleRun()} />;
}
