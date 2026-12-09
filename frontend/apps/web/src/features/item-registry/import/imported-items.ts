import type { ItemImportRowResult } from "@atlas/contracts/item-registry/item-import-api.contract";

/**
 * The questions a finished import gives a quiz (owner, 9 Dec: upload
 * questions from the course editor). Every row that names a question counts:
 * new ones, ones this batch added before (a resent chunk), and duplicates
 * that were skipped because the question is already in the bank, since the
 * file was meant for this quiz. Rows that weren't valid questions don't.
 * Returned in file order, each question once.
 */
export function importedItemIds(results: readonly ItemImportRowResult[]): string[] {
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const row of [...results].sort((a, b) => a.rowNumber - b.rowNumber)) {
    if (row.outcome === "rejected" || !row.itemId || seen.has(row.itemId)) continue;
    seen.add(row.itemId);
    ids.push(row.itemId);
  }
  return ids;
}

type Page<T> = { data: T[]; page: { nextCursor: string | null; hasMore: boolean } };

export type ImportedItemsApi<T extends { id: string }> = {
  listBatch: (batchId: string, cursor: string | undefined) => Promise<Page<T>>;
  getOne: (itemId: string) => Promise<T>;
};

/**
 * Loads those questions: the batch's own in pages of 100, then any others
 * (the skipped duplicates) one by one, a few at a time. A question removed
 * meanwhile is left out rather than failing the whole upload.
 */
export async function loadImportedItems<T extends { id: string }>(
  batchId: string,
  ids: readonly string[],
  api: ImportedItemsApi<T>,
): Promise<T[]> {
  const wanted = new Set(ids);
  const found = new Map<string, T>();

  let cursor: string | undefined;
  for (;;) {
    const page = await api.listBatch(batchId, cursor);
    for (const item of page.data) if (wanted.has(item.id)) found.set(item.id, item);
    if (!page.page.hasMore || !page.page.nextCursor) break;
    cursor = page.page.nextCursor;
  }

  const rest = ids.filter((id) => !found.has(id));
  const CONCURRENCY = 5;
  for (let start = 0; start < rest.length; start += CONCURRENCY) {
    const chunk = rest.slice(start, start + CONCURRENCY);
    const loaded = await Promise.all(
      chunk.map((id) =>
        api.getOne(id).then(
          (item) => item,
          (error: unknown) => {
            if ((error as { status?: unknown } | null)?.status === 404) return null;
            throw error;
          },
        ),
      ),
    );
    for (const item of loaded) if (item) found.set(item.id, item);
  }

  return ids.flatMap((id) => {
    const item = found.get(id);
    return item ? [item] : [];
  });
}
