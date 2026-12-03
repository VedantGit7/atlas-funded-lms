import type { TenantTx } from "@atlas/db";
import { searchRepository } from "./search.repository";
import { getRegisteredSearchSourceAdapters } from "./search-source-registry";
import type { SearchReindexCursor, ServiceCtx } from "./search.types";

const REINDEX_BATCH_SIZE = 50;

/**
 * Rebuilds the tenant's search index from its sources: every searchable record
 * is written again, and entries whose source is gone or no longer searchable
 * are removed, so the index ends up matching the data.
 */
export async function runSearchReindex(
  tx: TenantTx,
  ctx: ServiceCtx,
): Promise<{ indexed: number; removed: number }> {
  let indexed = 0;
  let removed = 0;

  const adapters = getRegisteredSearchSourceAdapters();

  for (const adapter of adapters) {
    let cursor: SearchReindexCursor | null = null;
    let continueBatch = true;
    const kept: string[] = [];

    while (continueBatch) {
      const batch = await adapter.iterateReindexBatch(tx, ctx, cursor, REINDEX_BATCH_SIZE);

      for (const projection of batch.projections) {
        if (projection.title.trim().length === 0) {
          await searchRepository.removeIndexEntry(tx, {
            sourceContext: projection.sourceContext,
            sourceType: projection.sourceType,
            sourceId: projection.sourceId,
          });
          removed += 1;
          continue;
        }

        await searchRepository.upsertIndexEntry(tx, projection);
        kept.push(projection.sourceId);
        indexed += 1;
      }

      cursor = batch.nextCursor;
      continueBatch = cursor !== null;
    }

    removed += await searchRepository.removeEntriesNotIn(tx, {
      sourceContext: adapter.sourceContext,
      sourceType: adapter.sourceType,
      keepSourceIds: kept,
    });
  }

  return { indexed, removed };
}
