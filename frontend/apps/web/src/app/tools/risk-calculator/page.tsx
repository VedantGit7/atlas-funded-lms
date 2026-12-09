import type { Metadata } from "next";
import { PageGate } from "../../../components/patterns/PageGate";
import { RiskCalculator } from "../../../features/tools/RiskCalculator";
import { ToolPageLayout } from "../../../features/tools/ToolPageLayout";

export const metadata: Metadata = {
  title: "Risk calculator",
  description: "Work out your position size from your account, risk per trade and stop loss.",
};

export default function RiskCalculatorPage() {
  return (
    <PageGate state="ready" title="Risk calculator">
      <ToolPageLayout
        title="Risk calculator"
        description="How big can this position be? Enter your account, how much of it you'll risk, and your entry and stop."
      >
        <RiskCalculator />
      </ToolPageLayout>
    </PageGate>
  );
}
