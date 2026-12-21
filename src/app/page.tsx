import Dashboard from "@/components/Dashboard";
import { getState } from "@/lib/state";

export const dynamic = "force-dynamic";

export default function Page() {
  const state = getState();
  return <Dashboard state={state} />;
}
