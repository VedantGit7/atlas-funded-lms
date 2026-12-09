import type { Metadata } from "next";
import { PageGate } from "../../components/patterns/PageGate";
import { ToolPageLayout } from "../../features/tools/ToolPageLayout";
import { ToolsHub } from "../../features/tools/ToolsHub";
import { hasSignedInViewer } from "../../lib/server/viewer-session";

export const metadata: Metadata = {
  title: "Trading tools",
  description: "A free risk calculator, trade journal and habit tracker for funded traders.",
};

export default async function ToolsPage() {
  const signedIn = await hasSignedInViewer();
  return (
    <PageGate state="ready" title="Trading tools">
      <ToolPageLayout
        title="Trading tools"
        description="Size every trade, keep a journal and build the habits that pass evaluations. Free, always."
        backToTools={false}
      >
        <ToolsHub signedIn={signedIn} />
      </ToolPageLayout>
    </PageGate>
  );
}
