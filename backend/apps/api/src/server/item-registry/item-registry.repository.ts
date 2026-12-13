import { randomUUID } from "node:crypto";
import type { TenantTx } from "@atlas/db";

/** The question behind a collection entry (see listCollectionItemSummaries). */
export type CollectionItemSummary = {
  stem: string | null;
  itemTypeKey: string;
  status: "DRAFT" | "REVIEW" | "PUBLISHED" | "ARCHIVED";
};

type ListedItemRow = {
  id: string;
  item_type_key: string;
  stem_json: unknown;
  explanation_json: unknown;
  status: string;
  tags: string[];
  created_by_membership_id: string | null;
  created_at: Date;
  updated_at: Date;
};

type CursorArgs = {
  limit: number;
  cursor?: string | undefined;
};

function takePlusOne(limit: number) {
  return Math.min(limit + 1, 101);
}

export function encodeExplanationJson(args: {
  answerKeyJson?: unknown;
  metadataJson?: unknown;
}): Record<string, unknown> | null {
  const payload: Record<string, unknown> = {};

  if (args.answerKeyJson !== undefined) {
    payload["answerKey"] = args.answerKeyJson;
  }

  if (args.metadataJson !== undefined) {
    payload["metadata"] = args.metadataJson;
  }

  return Object.keys(payload).length > 0 ? payload : null;
}

export function decodeExplanationJson(explanationJson: unknown): {
  answerKeyJson: unknown;
  metadataJson: unknown;
} {
  if (!explanationJson || typeof explanationJson !== "object" || Array.isArray(explanationJson)) {
    return { answerKeyJson: null, metadataJson: null };
  }

  const value = explanationJson as Record<string, unknown>;

  return {
    answerKeyJson: value["answerKey"] ?? null,
    metadataJson: value["metadata"] ?? null,
  };
}

export const itemRegistryRepository = {
  async listItemTypes(tx: TenantTx) {
    return tx.itemType.findMany({
      orderBy: { key: "asc" },
      select: {
        key: true,
        name: true,
        schema_json: true,
        renderer_key: true,
        is_builtin: true,
      },
    });
  },

  async findItemTypeByKey(tx: TenantTx, key: string) {
    return tx.itemType.findUnique({
      where: { key },
      select: {
        key: true,
        name: true,
        schema_json: true,
        renderer_key: true,
        is_builtin: true,
      },
    });
  },

  /**
   * One page of the item bank, newest change first, and the number of items
   * matching the filters across every page.
   *
   * The statement is fixed: a filter left out is passed as null and its
   * condition is true. The search matches the question text, a tag or the
   * import reference, ignoring case, with % and _ taken literally.
   */
  async listItems(
    tx: TenantTx,
    args: CursorArgs & {
      itemTypeKey?: string | undefined;
      status?: string | undefined;
      q?: string | undefined;
      importBatchId?: string | undefined;
      collectionId?: string | undefined;
    },
  ) {
    const type = args.itemTypeKey ?? null;
    const status = args.status ?? null;
    const batch = args.importBatchId ?? null;
    const collection = args.collectionId ?? null;
    const pattern = args.q ? `%${args.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
    const cursor = args.cursor ?? null;

    const rows = await tx.$queryRaw<ListedItemRow[]>`
        select i.id, i.item_type_key, i.stem_json, i.explanation_json, i.status::text as status,
               i.tags, i.created_by_membership_id, i.created_at, i.updated_at
          from items i
         where i.deleted_at is null
           and (${type}::text is null or i.item_type_key = ${type}::text)
           and (${status}::text is null or i.status::text = ${status}::text)
           and (${batch}::uuid is null or i.import_batch_id = ${batch}::uuid)
           and (${collection}::uuid is null
                or exists (select 1 from item_collection_items ci
                            where ci.item_id = i.id and ci.collection_id = ${collection}::uuid))
           and (${pattern}::text is null
                or i.stem_json->>'stem' ilike ${pattern}::text
                or i.import_reference ilike ${pattern}::text
                or exists (select 1 from unnest(i.tags) t where t ilike ${pattern}::text))
           and (${cursor}::uuid is null
                or (i.updated_at, i.id) < (select c.updated_at, c.id from items c
                                            where c.id = ${cursor}::uuid))
         order by i.updated_at desc, i.id desc
         limit ${takePlusOne(args.limit)}
      `;
    const counted = await tx.$queryRaw<Array<{ total: number }>>`
        select count(*)::int as total
          from items i
         where i.deleted_at is null
           and (${type}::text is null or i.item_type_key = ${type}::text)
           and (${status}::text is null or i.status::text = ${status}::text)
           and (${batch}::uuid is null or i.import_batch_id = ${batch}::uuid)
           and (${collection}::uuid is null
                or exists (select 1 from item_collection_items ci
                            where ci.item_id = i.id and ci.collection_id = ${collection}::uuid))
           and (${pattern}::text is null
                or i.stem_json->>'stem' ilike ${pattern}::text
                or i.import_reference ilike ${pattern}::text
                or exists (select 1 from unnest(i.tags) t where t ilike ${pattern}::text))
      `;

    return { rows, total: counted[0]?.total ?? 0 };
  },

  /**
   * Sets the status of up to `max` items the author created: the listed ids,
   * or the items matching the filter. Items already in that status are left
   * alone, so repeating the call finishes the rest. Returns the changed items
   * with their previous status, how many of the author's items still need the
   * change, and how many matching items belong to someone else (or, for
   * listed ids, no longer exist).
   */
  async bulkSetStatus(
    tx: TenantTx,
    args: {
      status: string;
      actorMembershipId: string;
      /** Owners and admins: every author's items, not only the actor's. */
      anyAuthor: boolean;
      max: number;
      itemIds: string[] | null;
      itemTypeKey: string | null;
      fromStatus: string | null;
      q: string | null;
      importBatchId: string | null;
    },
  ) {
    const target = args.status;
    const actor = args.actorMembershipId;
    const anyAuthor = args.anyAuthor;
    const ids = args.itemIds;
    const type = args.itemTypeKey;
    const from = args.fromStatus;
    const batch = args.importBatchId;
    const pattern = args.q ? `%${args.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;

    const picked = await tx.$queryRaw<Array<{ id: string; status: string }>>`
      select i.id, i.status::text as status
        from items i
       where i.deleted_at is null
         and i.status::text <> ${target}::text
         and (${anyAuthor}::boolean or i.created_by_membership_id = ${actor}::uuid)
         and (${ids}::uuid[] is null or i.id = any(${ids}::uuid[]))
         and (${type}::text is null or i.item_type_key = ${type}::text)
         and (${from}::text is null or i.status::text = ${from}::text)
         and (${batch}::uuid is null or i.import_batch_id = ${batch}::uuid)
         and (${pattern}::text is null
              or i.stem_json->>'stem' ilike ${pattern}::text
              or i.import_reference ilike ${pattern}::text
              or exists (select 1 from unnest(i.tags) t where t ilike ${pattern}::text))
       order by i.id
       limit ${args.max}
         for update
    `;

    if (picked.length > 0) {
      await tx.$executeRaw`
        update items
           set status = ${target}::"PublishStatus", updated_at = now()
         where id = any(${picked.map((row) => row.id)}::uuid[])
      `;
    }

    const counted = await tx.$queryRaw<Array<{ remaining: number; others: number; found: number }>>`
      select count(*) filter (where i.status::text <> ${target}::text
                                and (${anyAuthor}::boolean
                                     or i.created_by_membership_id = ${actor}::uuid))::int as remaining,
             count(*) filter (where i.status::text <> ${target}::text
                                and not ${anyAuthor}::boolean
                                and i.created_by_membership_id is distinct from ${actor}::uuid)::int as others,
             count(*)::int as found
        from items i
       where i.deleted_at is null
         and (${ids}::uuid[] is null or i.id = any(${ids}::uuid[]))
         and (${type}::text is null or i.item_type_key = ${type}::text)
         and (${from}::text is null or i.status::text = ${from}::text)
         and (${batch}::uuid is null or i.import_batch_id = ${batch}::uuid)
         and (${pattern}::text is null
              or i.stem_json->>'stem' ilike ${pattern}::text
              or i.import_reference ilike ${pattern}::text
              or exists (select 1 from unnest(i.tags) t where t ilike ${pattern}::text))
    `;
    const remaining = counted[0]?.remaining ?? 0;
    const others = counted[0]?.others ?? 0;
    const missing = ids ? Math.max(0, new Set(ids).size - (counted[0]?.found ?? 0)) : 0;

    return { changed: picked, remaining, skipped: others + missing };
  },

  /**
   * Whether anything depends on the item: a collection or deck, an
   * assessment, practice answers or review history. Such an item is never
   * deleted, so no learner record or assessment loses its question.
   */
  async isItemInUse(tx: TenantTx, itemId: string): Promise<boolean> {
    const rows = await tx.$queryRaw<Array<{ in_use: boolean }>>`
      select (exists (select 1 from item_collection_items x where x.item_id = ${itemId}::uuid)
           or exists (select 1 from assessment_items x where x.item_id = ${itemId}::uuid)
           or exists (select 1 from practice_responses x where x.item_id = ${itemId}::uuid)
           or exists (select 1 from srs_state x where x.item_id = ${itemId}::uuid)) as in_use
    `;
    return rows[0]?.in_use ?? false;
  },

  /**
   * Soft-deletes up to `max` of the author's items (anyone's with
   * anyAuthor) that nothing uses (see
   * isItemInUse): the listed ids, or the items matching the filter. Returns
   * the deleted items with their previous status, how many deletable items
   * remain (repeat the call), how many matching items are in use, and how
   * many belong to someone else (or, for listed ids, no longer exist).
   */
  async bulkDelete(
    tx: TenantTx,
    args: {
      actorMembershipId: string;
      /** Owners and admins: every author's items, not only the actor's. */
      anyAuthor: boolean;
      max: number;
      itemIds: string[] | null;
      itemTypeKey: string | null;
      status: string | null;
      q: string | null;
      importBatchId: string | null;
    },
  ) {
    const actor = args.actorMembershipId;
    const anyAuthor = args.anyAuthor;
    const ids = args.itemIds;
    const type = args.itemTypeKey;
    const status = args.status;
    const batch = args.importBatchId;
    const pattern = args.q ? `%${args.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;

    const deleted = await tx.$queryRaw<Array<{ id: string; status: string }>>`
      with picked as (
        select i.id, i.status::text as status
          from items i
         where i.deleted_at is null
           and (${anyAuthor}::boolean or i.created_by_membership_id = ${actor}::uuid)
           and (${ids}::uuid[] is null or i.id = any(${ids}::uuid[]))
           and (${type}::text is null or i.item_type_key = ${type}::text)
           and (${status}::text is null or i.status::text = ${status}::text)
           and (${batch}::uuid is null or i.import_batch_id = ${batch}::uuid)
           and (${pattern}::text is null
                or i.stem_json->>'stem' ilike ${pattern}::text
                or i.import_reference ilike ${pattern}::text
                or exists (select 1 from unnest(i.tags) t where t ilike ${pattern}::text))
           and not exists (select 1 from item_collection_items x
                            where x.tenant_id = i.tenant_id and x.item_id = i.id)
           and not exists (select 1 from assessment_items x
                            where x.tenant_id = i.tenant_id and x.item_id = i.id)
           and not exists (select 1 from practice_responses x
                            where x.tenant_id = i.tenant_id and x.item_id = i.id)
           and not exists (select 1 from srs_state x
                            where x.tenant_id = i.tenant_id and x.item_id = i.id)
         order by i.id
         limit ${args.max}
           for update
      )
      update items u
         set deleted_at = now(), status = 'ARCHIVED'::"PublishStatus", updated_at = now()
        from picked p
       where u.id = p.id
      returning u.id::text as id, p.status
    `;

    const counted = await tx.$queryRaw<
      Array<{ remaining: number; in_use: number; others: number; found: number }>
    >`
      with matching as (
        select i.id,
               (${anyAuthor}::boolean or i.created_by_membership_id = ${actor}::uuid) as mine,
               (exists (select 1 from item_collection_items x
                         where x.tenant_id = i.tenant_id and x.item_id = i.id)
                or exists (select 1 from assessment_items x
                            where x.tenant_id = i.tenant_id and x.item_id = i.id)
                or exists (select 1 from practice_responses x
                            where x.tenant_id = i.tenant_id and x.item_id = i.id)
                or exists (select 1 from srs_state x
                            where x.tenant_id = i.tenant_id and x.item_id = i.id)) as in_use
          from items i
         where i.deleted_at is null
           and (${ids}::uuid[] is null or i.id = any(${ids}::uuid[]))
           and (${type}::text is null or i.item_type_key = ${type}::text)
           and (${status}::text is null or i.status::text = ${status}::text)
           and (${batch}::uuid is null or i.import_batch_id = ${batch}::uuid)
           and (${pattern}::text is null
                or i.stem_json->>'stem' ilike ${pattern}::text
                or i.import_reference ilike ${pattern}::text
                or exists (select 1 from unnest(i.tags) t where t ilike ${pattern}::text))
      )
      select count(*) filter (where mine is true and not in_use)::int as remaining,
             count(*) filter (where mine is true and in_use)::int as in_use,
             count(*) filter (where mine is not true)::int as others,
             count(*)::int as found
        from matching
    `;
    const row = counted[0];
    // Listed ids that are gone count as skipped; those just deleted are not.
    const missing = ids ? Math.max(0, new Set(ids).size - (row?.found ?? 0) - deleted.length) : 0;

    return {
      deleted,
      remaining: row?.remaining ?? 0,
      inUse: row?.in_use ?? 0,
      skipped: (row?.others ?? 0) + missing,
    };
  },

  async createItem(
    tx: TenantTx,
    data: {
      tenantId: string;
      itemTypeKey: string;
      contentJson: unknown;
      answerKeyJson?: unknown;
      tags: string[];
      metadataJson?: unknown;
      createdByMembershipId: string;
    },
  ) {
    const itemId = randomUUID();
    const explanationJson = encodeExplanationJson({
      answerKeyJson: data.answerKeyJson,
      metadataJson: data.metadataJson,
    });

    await tx.$executeRaw`
      insert into items (
        id,
        tenant_id,
        item_type_key,
        stem_json,
        explanation_json,
        status,
        tags,
        created_by_membership_id,
        created_at,
        updated_at
      )
      values (
        ${itemId}::uuid,
        ${data.tenantId}::uuid,
        ${data.itemTypeKey},
        ${JSON.stringify(data.contentJson)}::jsonb,
        ${explanationJson ? JSON.stringify(explanationJson) : null}::jsonb,
        'DRAFT'::"PublishStatus",
        ${data.tags}::text[],
        ${data.createdByMembershipId}::uuid,
        now(),
        now()
      )
    `;

    const item = await this.findItemById(tx, itemId);
    if (!item) {
      throw new Error("ITEM_CREATE_FAILED");
    }

    return item;
  },

  async findItemById(tx: TenantTx, itemId: string) {
    return tx.item.findFirst({
      where: {
        id: itemId,
        deleted_at: null,
      },
      select: {
        id: true,
        item_type_key: true,
        stem_json: true,
        explanation_json: true,
        status: true,
        tags: true,
        created_by_membership_id: true,
        created_at: true,
        updated_at: true,
      },
    });
  },

  /**
   * Many items and their options in two queries, rather than two per item
   * (audit §3.2: a 100-question exam cost about 200 queries per load). Keyed
   * by item id; a deleted or missing item is absent. Options are in position
   * order, as from `listItemOptions`.
   */
  async loadItemsWithOptions(tx: TenantTx, itemIds: readonly string[]) {
    const ids = [...new Set(itemIds)];
    const [items, options] = await Promise.all([
      tx.item.findMany({
        where: { id: { in: ids }, deleted_at: null },
        select: {
          id: true,
          item_type_key: true,
          stem_json: true,
          explanation_json: true,
          status: true,
          tags: true,
          created_by_membership_id: true,
          created_at: true,
          updated_at: true,
        },
      }),
      tx.itemOption.findMany({
        where: { item_id: { in: ids } },
        orderBy: [{ item_id: "asc" }, { position: "asc" }],
        select: {
          id: true,
          item_id: true,
          option_json: true,
          is_correct: true,
          position: true,
        },
      }),
    ]);

    type Option = Omit<(typeof options)[number], "item_id">;
    const loaded = new Map<string, { item: (typeof items)[number]; options: Option[] }>();
    for (const item of items) {
      loaded.set(item.id, { item, options: [] });
    }
    for (const { item_id: itemId, ...option } of options) {
      loaded.get(itemId)?.options.push(option);
    }
    return loaded;
  },

  async listItemOptions(tx: TenantTx, itemId: string) {
    return tx.itemOption.findMany({
      where: { item_id: itemId },
      orderBy: { position: "asc" },
      select: {
        id: true,
        option_json: true,
        is_correct: true,
        position: true,
      },
    });
  },

  async updateItem(
    tx: TenantTx,
    itemId: string,
    data: {
      contentJson?: unknown;
      answerKeyJson?: unknown;
      tags?: string[];
      metadataJson?: unknown;
      status?: string;
      existingExplanationJson?: unknown;
    },
  ) {
    const currentExplanation =
      data.existingExplanationJson && typeof data.existingExplanationJson === "object"
        ? (data.existingExplanationJson as Record<string, unknown>)
        : {};

    const nextExplanation =
      data.answerKeyJson !== undefined || data.metadataJson !== undefined
        ? encodeExplanationJson({
            answerKeyJson:
              data.answerKeyJson !== undefined
                ? data.answerKeyJson
                : currentExplanation["answerKey"],
            metadataJson:
              data.metadataJson !== undefined ? data.metadataJson : currentExplanation["metadata"],
          })
        : undefined;

    return tx.item.update({
      where: { id: itemId },
      data: {
        ...(data.contentJson !== undefined ? { stem_json: data.contentJson as never } : {}),
        ...(nextExplanation !== undefined
          ? {
              explanation_json:
                nextExplanation === null ? (null as never) : (nextExplanation as never),
            }
          : {}),
        ...(data.tags !== undefined ? { tags: data.tags as never } : {}),
        ...(data.status !== undefined ? { status: data.status as never } : {}),
      },
      select: {
        id: true,
        item_type_key: true,
        stem_json: true,
        explanation_json: true,
        status: true,
        tags: true,
        created_by_membership_id: true,
        created_at: true,
        updated_at: true,
      },
    });
  },

  async replaceItemOptions(
    tx: TenantTx,
    tenantId: string,
    itemId: string,
    options: Array<{
      /** Set by the service when the answer key must name this option. */
      id?: string;
      optionJson: unknown;
      isCorrect?: boolean | null | undefined;
      position: number;
    }>,
  ) {
    await tx.itemOption.deleteMany({
      where: { item_id: itemId },
    });

    for (const option of options) {
      await tx.$executeRaw`
        insert into item_options (
          id,
          tenant_id,
          item_id,
          option_json,
          is_correct,
          position,
          created_at,
          updated_at
        )
        values (
          ${option.id ?? randomUUID()}::uuid,
          ${tenantId}::uuid,
          ${itemId}::uuid,
          ${JSON.stringify(option.optionJson)}::jsonb,
          ${option.isCorrect ?? null},
          ${option.position},
          now(),
          now()
        )
      `;
    }
  },

  async softDeleteItem(tx: TenantTx, itemId: string) {
    return tx.item.update({
      where: { id: itemId },
      data: {
        deleted_at: new Date(),
        status: "ARCHIVED" as never,
      },
      select: { id: true },
    });
  },

  async listDimensionWeights(tx: TenantTx, itemId: string) {
    return tx.itemDimensionWeight.findMany({
      where: { item_id: itemId },
      orderBy: { dimension_id: "asc" },
      select: {
        id: true,
        item_id: true,
        dimension_id: true,
        weight: true,
      },
    });
  },

  async replaceDimensionWeights(
    tx: TenantTx,
    tenantId: string,
    itemId: string,
    weights: Array<{ dimensionId: string; weight: number }>,
  ) {
    await tx.itemDimensionWeight.deleteMany({ where: { item_id: itemId } });

    for (const weight of weights) {
      await tx.$executeRaw`
        insert into item_dimension_weights (
          id,
          tenant_id,
          item_id,
          dimension_id,
          weight,
          created_at
        )
        values (
          ${randomUUID()}::uuid,
          ${tenantId}::uuid,
          ${itemId}::uuid,
          ${weight.dimensionId}::uuid,
          ${weight.weight},
          now()
        )
      `;
    }
  },

  async listCollections(
    tx: TenantTx,
    args: CursorArgs & {
      collectionType?: "deck" | "quiz_bank" | "practice_set" | undefined;
      status?: string | undefined;
    },
  ) {
    const rows = await tx.itemCollection.findMany({
      where: {
        deleted_at: null,
        ...(args.collectionType ? { collection_type: args.collectionType } : {}),
        ...(args.status ? { status: args.status as never } : {}),
      },
      orderBy: [{ updated_at: "desc" }, { id: "desc" }],
      take: takePlusOne(args.limit),
      ...(args.cursor ? { cursor: { id: args.cursor }, skip: 1 } : {}),
      select: {
        id: true,
        slug: true,
        title: true,
        collection_type: true,
        status: true,
        metadata_json: true,
        created_at: true,
        updated_at: true,
      },
    });

    const counts = await Promise.all(
      rows.map(async (row) => {
        const count = await tx.itemCollectionItem.count({
          where: { collection_id: row.id },
        });
        return { id: row.id, count };
      }),
    );

    const countById = new Map(counts.map((entry) => [entry.id, entry.count]));

    return rows.map((row) => ({
      ...row,
      item_count: countById.get(row.id) ?? 0,
    }));
  },

  async createCollection(
    tx: TenantTx,
    data: {
      tenantId: string;
      slug: string;
      title: string;
      collectionType: "deck" | "quiz_bank" | "practice_set";
      metadataJson?: unknown;
    },
  ) {
    const collectionId = randomUUID();

    await tx.$executeRaw`
      insert into item_collections (
        id,
        tenant_id,
        slug,
        title,
        collection_type,
        status,
        metadata_json,
        created_at,
        updated_at
      )
      values (
        ${collectionId}::uuid,
        ${data.tenantId}::uuid,
        ${data.slug},
        ${data.title},
        ${data.collectionType},
        'DRAFT'::"PublishStatus",
        ${data.metadataJson ? JSON.stringify(data.metadataJson) : null}::jsonb,
        now(),
        now()
      )
    `;

    const collection = await this.findCollectionById(tx, collectionId);
    if (!collection) {
      throw new Error("COLLECTION_CREATE_FAILED");
    }

    return collection;
  },

  async findCollectionById(tx: TenantTx, collectionId: string) {
    return tx.itemCollection.findFirst({
      where: { id: collectionId, deleted_at: null },
      select: {
        id: true,
        slug: true,
        title: true,
        collection_type: true,
        status: true,
        metadata_json: true,
        created_at: true,
        updated_at: true,
      },
    });
  },

  async updateCollection(
    tx: TenantTx,
    collectionId: string,
    data: {
      slug?: string;
      title?: string;
      collectionType?: "deck" | "quiz_bank" | "practice_set";
      metadataJson?: unknown;
      status?: string;
    },
  ) {
    return tx.itemCollection.update({
      where: { id: collectionId },
      data: {
        ...(data.slug !== undefined ? { slug: data.slug } : {}),
        ...(data.title !== undefined ? { title: data.title } : {}),
        ...(data.collectionType !== undefined ? { collection_type: data.collectionType } : {}),
        ...(data.metadataJson !== undefined
          ? { metadata_json: (data.metadataJson ?? null) as never }
          : {}),
        ...(data.status !== undefined ? { status: data.status as never } : {}),
      },
      select: {
        id: true,
        slug: true,
        title: true,
        collection_type: true,
        status: true,
        metadata_json: true,
        created_at: true,
        updated_at: true,
      },
    });
  },

  async softDeleteCollection(tx: TenantTx, collectionId: string) {
    return tx.itemCollection.update({
      where: { id: collectionId },
      data: {
        deleted_at: new Date(),
        status: "ARCHIVED" as never,
      },
      select: { id: true },
    });
  },

  async addItemToCollection(
    tx: TenantTx,
    data: {
      tenantId: string;
      collectionId: string;
      itemId: string;
      position: number;
      weight?: number | undefined;
    },
  ) {
    const rowId = randomUUID();

    await tx.$executeRaw`
      insert into item_collection_items (
        id,
        tenant_id,
        collection_id,
        item_id,
        position,
        weight,
        created_at
      )
      values (
        ${rowId}::uuid,
        ${data.tenantId}::uuid,
        ${data.collectionId}::uuid,
        ${data.itemId}::uuid,
        ${data.position},
        ${data.weight ?? null},
        now()
      )
    `;

    const row = await tx.itemCollectionItem.findFirst({
      where: { id: rowId },
      select: {
        id: true,
        collection_id: true,
        item_id: true,
        position: true,
        weight: true,
      },
    });

    if (!row) {
      throw new Error("COLLECTION_ITEM_CREATE_FAILED");
    }

    return row;
  },

  async removeItemFromCollection(tx: TenantTx, collectionId: string, itemId: string) {
    return tx.itemCollectionItem.deleteMany({
      where: {
        collection_id: collectionId,
        item_id: itemId,
      },
    });
  },

  async listCollectionItems(tx: TenantTx, collectionId: string) {
    return tx.itemCollectionItem.findMany({
      where: { collection_id: collectionId },
      orderBy: { position: "asc" },
      select: {
        id: true,
        collection_id: true,
        item_id: true,
        position: true,
        weight: true,
      },
    });
  },

  /** The questions behind collection entries: text, type and status. */
  async listCollectionItemSummaries(tx: TenantTx, itemIds: string[]) {
    if (itemIds.length === 0) return new Map<string, CollectionItemSummary>();
    const rows = await tx.item.findMany({
      where: { id: { in: itemIds }, deleted_at: null },
      select: { id: true, item_type_key: true, stem_json: true, status: true },
    });
    return new Map(
      rows.map((row): [string, CollectionItemSummary] => {
        const stem =
          row.stem_json && typeof row.stem_json === "object" && !Array.isArray(row.stem_json)
            ? (row.stem_json as Record<string, unknown>)["stem"]
            : null;
        return [
          row.id,
          {
            stem: typeof stem === "string" && stem.trim() ? stem.trim() : null,
            itemTypeKey: row.item_type_key,
            status: row.status,
          },
        ];
      }),
    );
  },

  /** The highest position used in a collection, or 0 when it is empty. */
  async maxCollectionPosition(tx: TenantTx, collectionId: string): Promise<number> {
    const result = await tx.itemCollectionItem.aggregate({
      where: { collection_id: collectionId },
      _max: { position: true },
    });
    return result._max.position ?? 0;
  },
};
