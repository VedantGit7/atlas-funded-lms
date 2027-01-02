import type { Metadata } from "next";
import { PageGate, PageHeader } from "../../../components/patterns/PageGate";
import { SavedLessonsClient } from "../../../features/bookmarks/SavedLessonsClient";
import { SavedTermsClient } from "../../../features/bookmarks/SavedTermsClient";
import { ServerApiError, serverApi } from "../../../lib/server-api";
import type {
  MyBookmarksResponse,
  MySavedTermsResponse,
} from "@atlas/contracts/bookmarks/bookmarks.schemas";

export const metadata: Metadata = { title: "Saved" };

/** Saved terms are a side list: if they fail to load, the lessons still show. */
async function loadSavedTerms(): Promise<MySavedTermsResponse["data"]["items"]> {
  try {
    const response = await serverApi.get<MySavedTermsResponse>("/api/v1/me/saved-terms");
    return response.data.items;
  } catch {
    return [];
  }
}

/** The learner's saved lessons and glossary terms (competitor plan #9). */
export default async function SavedLessonsPage() {
  try {
    const [response, terms] = await Promise.all([
      serverApi.get<MyBookmarksResponse>("/api/v1/me/bookmarks"),
      loadSavedTerms(),
    ]);
    return (
      <PageGate state="ready" title="Saved">
        <div className="space-y-8">
          <PageHeader
            title="Saved"
            description="Lessons and glossary terms you saved to come back to, with your notes."
          />
          <SavedLessonsClient initialItems={response.data.items} hasSavedTerms={terms.length > 0} />
          <SavedTermsClient initialItems={terms} />
        </div>
      </PageGate>
    );
  } catch (error) {
    if (error instanceof ServerApiError && (error.status === 401 || error.status === 403)) {
      return (
        <PageGate
          state="denied"
          title="Saved"
          deniedMessage="Sign in to see the lessons and terms you saved."
        />
      );
    }
    if (error instanceof ServerApiError) {
      return (
        <PageGate
          state="error"
          title="Saved"
          errorMessage={`Saved lessons could not be loaded. Request ID: ${error.requestId}`}
        />
      );
    }
    throw error;
  }
}
