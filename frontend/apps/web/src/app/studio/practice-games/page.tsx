import { PageGate } from "../../../components/patterns/PageGate";
import { PracticeGamesHub } from "../../../features/practice-games/PracticeGamesHub";
import type { PracticeGamesResponse } from "../../../features/practice-games/practice-games-api";
import { ServerApiError, serverApi } from "../../../lib/server-api";

const TITLE = "Practice games";

/** Studio › Practice games (owner, 11 Dec 2026): add questions to the games learners play. */
export default async function PracticeGamesPage() {
  try {
    const games = await serverApi.get<PracticeGamesResponse>("/api/v1/practice-games");
    return (
      <PageGate state="ready" title={TITLE}>
        <main className="mx-auto max-w-5xl space-y-5">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-[var(--admin-on-surface)] md:text-3xl">
              {TITLE}
            </h1>
            <p className="mt-0.5 max-w-2xl text-sm text-[var(--admin-on-surface-variant)]">
              Add questions to the games learners play in Practice. Pick a game, download its
              template, fill it in and upload it. The questions are live straight away, unless you
              choose to preview them first.
            </p>
          </div>
          <PracticeGamesHub data={games.data} />
        </main>
      </PageGate>
    );
  } catch (error) {
    if (error instanceof ServerApiError && (error.status === 401 || error.status === 403)) {
      return (
        <PageGate
          state="denied"
          title={TITLE}
          deniedMessage="You do not have permission to manage practice games."
        />
      );
    }
    if (error instanceof ServerApiError) {
      return (
        <PageGate
          state="error"
          title={TITLE}
          errorMessage={`Failed to load practice games. Request ID: ${error.requestId}`}
        />
      );
    }
    throw error;
  }
}
