import type { Metadata } from "next";
import { PageGate } from "../../../components/patterns/PageGate";
import { ToolPageLayout } from "../../../features/tools/ToolPageLayout";
import { TradeJournal } from "../../../features/tools/TradeJournal";

export const metadata: Metadata = {
  title: "Trade journal",
};

export default function TradeJournalPage() {
  return (
    <PageGate state="ready" title="Trade journal">
      <ToolPageLayout
        title="Trade journal"
        description="Every trade you write down here is saved to your account. Only you can see it."
      >
        <TradeJournal />
      </ToolPageLayout>
    </PageGate>
  );
}
