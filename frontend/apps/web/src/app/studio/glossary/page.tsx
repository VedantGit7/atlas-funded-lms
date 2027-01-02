import type { GlossaryTerm } from "@atlas/contracts/glossary/glossary.schemas";
import { PageGate } from "../../../components/patterns/PageGate";
import { GlossaryManager } from "../../../features/glossary/GlossaryManager";
import { ServerApiError, serverApi } from "../../../lib/server-api";

export default async function StudioGlossaryPage() {
  try {
    const response = await serverApi.get<{ data: { items: GlossaryTerm[] } }>("/api/v1/glossary");
    return (
      <PageGate state="ready" title="Glossary">
        <GlossaryManager initial={response.data.items} />
      </PageGate>
    );
  } catch (error) {
    if (error instanceof ServerApiError && (error.status === 401 || error.status === 403)) {
      return (
        <PageGate
          state="denied"
          title="Glossary"
          deniedMessage="You do not have permission to manage the glossary."
        />
      );
    }
    throw error;
  }
}
