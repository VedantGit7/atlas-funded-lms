import type { Metadata } from "next";
import type { MyResultsResponse } from "@atlas/contracts/results-wall/results-wall.schemas";
import { PageGate, PageHeader } from "../../../components/patterns/PageGate";
import { MyResultsClient } from "../../../features/results-wall/MyResultsClient";
import { ServerApiError, serverApi } from "../../../lib/server-api";

export const metadata: Metadata = { title: "My results" };

/** The learner shares results for the academy's results wall (competitor plan #17). */
export default async function MyResultsPage() {
  try {
    const [results, me] = await Promise.all([
      serverApi.get<MyResultsResponse>("/api/v1/me/results"),
      serverApi
        .get<{ data: { profile: { displayName: string | null } | null } }>("/api/v1/me")
        .catch(() => null),
    ]);
    return (
      <PageGate state="ready" title="My results">
        <div className="space-y-6">
          <PageHeader
            title="My results"
            description="Share a trading result for the academy's results wall."
          />
          <MyResultsClient
            initialItems={results.data.items}
            displayName={me?.data.profile?.displayName ?? null}
          />
        </div>
      </PageGate>
    );
  } catch (error) {
    if (error instanceof ServerApiError && (error.status === 401 || error.status === 403)) {
      return (
        <PageGate
          state="denied"
          title="My results"
          deniedMessage="Sign in to share your results."
        />
      );
    }
    if (error instanceof ServerApiError) {
      return (
        <PageGate
          state="error"
          title="My results"
          errorMessage={`Your results could not be loaded. Request ID: ${error.requestId}`}
        />
      );
    }
    throw error;
  }
}
