import Link from "next/link";
import { notFound } from "next/navigation";
import type { z } from "zod";
import { PageGate } from "../../../../components/patterns/PageGate";
import type { itemTypeListResponseSchema } from "../../../../features/item-registry/item-registry-response-schemas";
import { PracticeGameUploader } from "../../../../features/practice-games/PracticeGameUploader";
import type { PracticeGamesResponse } from "../../../../features/practice-games/practice-games-api";
import { practiceGameConfig } from "../../../../features/practice-games/practice-games-config";
import { ServerApiError, serverApi } from "../../../../lib/server-api";

type ItemTypeListResponse = z.infer<typeof itemTypeListResponseSchema>;

/** Studio › Practice games › one game: its template, its upload and its sets. */
export default async function PracticeGamePage({ params }: { params: Promise<{ game: string }> }) {
  const { game } = await params;
  const config = practiceGameConfig(game);
  if (!config) notFound();
  const title = `Add questions to ${config.name}`;

  try {
    const [itemTypes, games] = await Promise.all([
      serverApi.get<ItemTypeListResponse>("/api/v1/item-types"),
      serverApi.get<PracticeGamesResponse>("/api/v1/practice-games"),
    ]);
    return (
      <PageGate state="ready" title={title}>
        <main className="mx-auto max-w-5xl space-y-5">
          <div>
            <nav className="mb-1 text-sm text-[var(--admin-on-surface-variant)]">
              <Link
                href="/studio/practice-games"
                className="transition-colors hover:text-[var(--admin-on-surface)]"
              >
                Practice games
              </Link>
              {" / "}
              <span className="text-[var(--admin-on-surface)]">{config.name}</span>
            </nav>
            <h1 className="text-2xl font-bold tracking-tight text-[var(--admin-on-surface)] md:text-3xl">
              {title}
            </h1>
            <p className="mt-0.5 max-w-2xl text-sm text-[var(--admin-on-surface-variant)]">
              {config.summary} Download the template, fill in one {config.rowNoun.one} per row and
              upload it. Every row is checked first; the {config.rowNoun.many} go live when you
              import them, unless you choose to preview them first.
            </p>
          </div>
          <PracticeGameUploader
            game={config.game}
            itemTypes={itemTypes.data}
            initial={games.data}
          />
        </main>
      </PageGate>
    );
  } catch (error) {
    if (error instanceof ServerApiError && (error.status === 401 || error.status === 403)) {
      return (
        <PageGate
          state="denied"
          title={title}
          deniedMessage="You do not have permission to manage practice games."
        />
      );
    }
    if (error instanceof ServerApiError) {
      return (
        <PageGate
          state="error"
          title={title}
          errorMessage={`Failed to load practice games. Request ID: ${error.requestId}`}
        />
      );
    }
    throw error;
  }
}
