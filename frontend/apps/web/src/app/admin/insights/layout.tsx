import type { ReactNode } from "react";
import { AdminPageGate } from "../../../components/patterns/AdminPageGate";
import { serverApi } from "../../../lib/server-api";
import { notOnPlanMessage } from "@/lib/plan-messages";

type EntitlementsResponse = { data: Array<{ key: string; enabled: boolean }> };

/** The plan switch every Insights endpoint requires (insights.route-metadata.ts). */
const INSIGHTS_ENTITLEMENT = "analytics.dashboard.view";

async function insightsOnPlan(): Promise<boolean> {
  try {
    const response = await serverApi.get<EntitlementsResponse>("/api/v1/entitlements");
    return response.data.some((entry) => entry.key === INSIGHTS_ENTITLEMENT && entry.enabled);
  } catch {
    // Unknown: let the pages load and report their own errors.
    return true;
  }
}

/**
 * When the plan leaves Insights out, every Insights page says so once,
 * instead of each dashboard failing with "Could not load insight data"
 * (QA S2.1, review 1 C13). The menu hides Insights in that case too.
 */
export default async function AdminInsightsLayout({ children }: { children: ReactNode }) {
  if (!(await insightsOnPlan())) {
    return (
      <AdminPageGate
        screenId="T49"
        state="denied"
        title="Insights"
        deniedMessage={notOnPlanMessage("Insights")}
      />
    );
  }
  return children;
}
