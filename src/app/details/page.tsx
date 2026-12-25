import type { Metadata } from "next";
import Look from "@/components/Look";
import Dashboard from "@/components/Dashboard";
import { getState } from "@/lib/state";
import { exampleRun } from "@/lib/tryStore";
import "../inner.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "JimatProof: details and evidence" };

export default function Page() {
  return (
    <Look page="inner details">
      <Dashboard state={getState()} run={exampleRun()} />
    </Look>
  );
}
