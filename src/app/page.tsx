import Dashboard from "@/components/Dashboard";
import { getState } from "@/lib/state";
import { exampleRun } from "@/lib/tryStore";

export const dynamic = "force-dynamic";

export default function Page() {
  const state = getState();
  return <Dashboard state={state} run={exampleRun()} />;
}
