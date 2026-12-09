import { describe, expect, it, vi } from "vitest";
import {
  importedItemIds,
  loadImportedItems,
} from "../../../frontend/apps/web/src/features/item-registry/import/imported-items";

/**
 * Upload questions in the course editor's quiz (owner, 9 Dec): a finished
 * import gives the quiz every question its file names, in file order.
 */

const row = (
  rowNumber: number,
  outcome: "imported" | "duplicate" | "rejected" | "already_imported",
  itemId: string | null,
) => ({ rowNumber, outcome, itemId, issues: [] });

describe("questions from an upload", () => {
  it("keeps new, resent and already-in-the-bank questions in file order, each once", () => {
    expect(
      importedItemIds([
        row(4, "imported", "d"),
        row(2, "duplicate", "b"),
        row(3, "rejected", null),
        row(1, "imported", "a"),
        row(5, "already_imported", "e"),
        row(6, "duplicate", "b"),
        row(7, "duplicate", null),
      ]),
    ).toEqual(["a", "b", "d", "e"]);
  });

  it("loads the batch in pages, the rest one by one, and skips a question deleted meanwhile", async () => {
    const listBatch = vi
      .fn()
      .mockResolvedValueOnce({ data: [{ id: "a" }], page: { nextCursor: "a", hasMore: true } })
      .mockResolvedValueOnce({
        data: [{ id: "d" }, { id: "other" }],
        page: { nextCursor: null, hasMore: false },
      });
    const getOne = vi.fn(async (id: string) => {
      if (id === "gone") throw Object.assign(new Error("not found"), { status: 404 });
      return { id };
    });

    const items = await loadImportedItems("batch-1", ["a", "b", "gone", "d"], {
      listBatch,
      getOne,
    });

    expect(items.map((item) => item.id)).toEqual(["a", "b", "d"]);
    expect(listBatch).toHaveBeenNthCalledWith(1, "batch-1", undefined);
    expect(listBatch).toHaveBeenNthCalledWith(2, "batch-1", "a");
    expect(getOne.mock.calls.map(([id]) => id)).toEqual(["b", "gone"]);
  });

  it("fails on any other error, so the dialog can offer to try again", async () => {
    await expect(
      loadImportedItems("batch-1", ["b"], {
        listBatch: async () => ({ data: [], page: { nextCursor: null, hasMore: false } }),
        getOne: async () => {
          throw Object.assign(new Error("offline"), { status: 503 });
        },
      }),
    ).rejects.toThrow("offline");
  });
});
