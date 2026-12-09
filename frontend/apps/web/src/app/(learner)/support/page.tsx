import type { Metadata } from "next";
import { PageGate } from "../../../components/patterns/PageGate";
import { SupportInboxClient } from "../../../features/support/components/SupportInboxClient";

export const metadata: Metadata = {
  title: "Contact support",
  description: "Write to the academy team and read their replies.",
};

type PageProps = {
  searchParams: Promise<{ conversation?: string | string[] }>;
};

/** Contact support (QA R2 H27): a learner's messages to the academy team. */
export default async function SupportPage({ searchParams }: PageProps) {
  const { conversation } = await searchParams;
  const initialConversationId = typeof conversation === "string" ? conversation : null;

  return (
    <PageGate state="ready" title="Contact support">
      <SupportInboxClient initialConversationId={initialConversationId} />
    </PageGate>
  );
}
