import { randomUUID } from "node:crypto";
import type { TenantTx } from "@atlas/db";
import { auditWriter } from "@atlas/audit";
import { AtlasHttpError } from "@atlas/core/http/errors";
import {
  decodeExplanationJson,
  itemRegistryRepository,
} from "../item-registry/item-registry.repository";
import {
  itemRegistryService,
  mayActOnAnyAuthorsItem,
} from "../item-registry/item-registry.service";
import { BULK_ITEM_STATUS_MAX } from "../item-registry/schemas";
import {
  PRACTICE_GAME_ITEM_TYPES,
  PRACTICE_GAMES,
  type AddPracticeSetQuestionsBody,
  type CreatePracticeSetBody,
  type PracticeGame,
  type PracticeSet,
  type UpdatePracticeSetBody,
} from "./practice-games.schemas";

type ServiceCtx = {
  tenantId: string;
  actorMembershipId: string;
  requestId: string;
};

function auditActor(ctx: ServiceCtx) {
  return {
    tenantId: ctx.tenantId,
    actorMembershipId: ctx.actorMembershipId,
    platformPrincipalId: null,
    requestId: ctx.requestId,
  };
}

function practiceSetNotFound(): AtlasHttpError {
  return new AtlasHttpError({
    code: "PERMISSION_DENIED",
    status: 404,
    message: "This practice set was not found. It may have been deleted.",
  });
}

function practiceSetInvalid(message: string): AtlasHttpError {
  return new AtlasHttpError({ code: "VALIDATION_ERROR", status: 400, message });
}

const GAME_NAMES: Record<PracticeGame, string> = {
  swipe: "Swipe",
  flashcards: "Flashcards",
  quiz: "Learn and Test",
  match: "Match",
};

type SetRow = {
  id: string;
  title: string;
  status: string;
  metadata_json: unknown;
  created_at: Date;
  course_title: string | null;
  question_count: bigint;
  learners: bigint;
  answers: bigint;
  correct: bigint;
};

function readMetadata(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function readGame(metadata: Record<string, unknown>): PracticeGame | null {
  const game = metadata["practiceGame"];
  return typeof game === "string" && (PRACTICE_GAMES as readonly string[]).includes(game)
    ? (game as PracticeGame)
    : null;
}

function toPracticeSet(row: SetRow): PracticeSet | null {
  const metadata = readMetadata(row.metadata_json);
  const game = readGame(metadata);
  if (!game) return null;
  const courseId = metadata["courseId"];
  return {
    id: row.id,
    title: row.title,
    game,
    courseId: typeof courseId === "string" && courseId ? courseId : null,
    courseTitle: row.course_title,
    live: row.status === "PUBLISHED",
    questionCount: Number(row.question_count),
    createdAt: row.created_at.toISOString(),
    stats: {
      learners: Number(row.learners),
      answers: Number(row.answers),
      correct: Number(row.correct),
    },
  };
}

/** The academy's practice sets: Studio decks made from Practice games. */
async function listSetRows(tx: TenantTx, setId: string | null): Promise<SetRow[]> {
  return tx.$queryRaw<SetRow[]>`
    select
      ic.id::text,
      ic.title,
      ic.status::text as status,
      ic.metadata_json,
      ic.created_at,
      c.title as course_title,
      (
        select count(*)::bigint
        from item_collection_items ici
        inner join items i
          on i.id = ici.item_id
         and i.deleted_at is null
         and i.status = 'PUBLISHED'::"PublishStatus"
        where ici.collection_id = ic.id
      ) as question_count,
      st.learners,
      st.answers,
      st.correct
    from item_collections ic
    left join courses c
      on c.id::text = ic.metadata_json->>'courseId'
     and c.deleted_at is null
    -- Every practice answer to the set's questions, from any session.
    left join lateral (
      select
        count(distinct pr.membership_id)::bigint as learners,
        count(*)::bigint as answers,
        count(*) filter (where pr.is_correct)::bigint as correct
      from practice_responses pr
      where pr.item_id in (
        select sci.item_id from item_collection_items sci where sci.collection_id = ic.id
      )
    ) st on true
    where ic.deleted_at is null
      and ic.collection_type = 'deck'
      and ic.created_by_membership_id is null
      and ic.metadata_json ? 'practiceGame'
      and (${setId}::uuid is null or ic.id = ${setId}::uuid)
    order by ic.created_at desc, ic.id desc
  `;
}

async function requireSet(tx: TenantTx, setId: string): Promise<PracticeSet> {
  const row = (await listSetRows(tx, setId))[0];
  const set = row ? toPracticeSet(row) : null;
  if (!set) throw practiceSetNotFound();
  return set;
}

async function requireCourse(tx: TenantTx, courseId: string): Promise<void> {
  const rows = await tx.$queryRaw<Array<{ id: string }>>`
    select id::text from courses where id = ${courseId}::uuid and deleted_at is null limit 1
  `;
  if (!rows[0]) {
    throw practiceSetInvalid("That course was not found. Choose another course or All learners.");
  }
}

/**
 * Checks that uploaded questions fit the game and publishes the drafts the
 * upload made (imports start as drafts). Returns the questions still in the
 * bank, in upload order.
 */
async function checkAndPublish(
  tx: TenantTx,
  ctx: ServiceCtx,
  game: PracticeGame,
  requested: readonly string[],
): Promise<string[]> {
  const itemIds = [...new Set(requested)];
  const allowed = PRACTICE_GAME_ITEM_TYPES[game];
  const items = await tx.$queryRaw<Array<{ id: string; item_type_key: string }>>`
    select id::text, item_type_key
    from items
    where id = any(${itemIds}::uuid[])
      and deleted_at is null
  `;
  if (items.length === 0) {
    throw practiceSetInvalid("None of these questions are in the question bank any more.");
  }
  const wrongType = items.filter((item) => !allowed.includes(item.item_type_key));
  if (wrongType.length > 0) {
    throw practiceSetInvalid(
      `${String(wrongType.length)} of these questions can't be played in ${GAME_NAMES[game]}. Upload them with that game's template.`,
    );
  }
  const found = new Set(items.map((item) => item.id));
  const ordered = itemIds.filter((id) => found.has(id));

  // Publish the drafts the upload made, a batch at a time.
  const anyAuthor = await mayActOnAnyAuthorsItem(tx, ctx, "item.update");
  for (;;) {
    const result = await itemRegistryRepository.bulkSetStatus(tx, {
      status: "PUBLISHED",
      actorMembershipId: ctx.actorMembershipId,
      anyAuthor,
      max: BULK_ITEM_STATUS_MAX,
      itemIds: ordered,
      itemTypeKey: null,
      fromStatus: "DRAFT",
      q: null,
      importBatchId: null,
    });
    for (const item of result.changed) {
      await auditWriter.write(tx, auditActor(ctx), {
        action: "item.updated",
        target: { type: "item", id: item.id },
        before: { status: item.status },
        after: { status: "PUBLISHED" },
        metadata: { changedFields: ["status"], answerKeyChanged: false, bulk: true },
      });
    }
    if (result.changed.length === 0 || result.remaining === 0) break;
  }
  return ordered;
}

export const practiceGamesService = {
  /** Every game with its counts, every practice set, and the courses a set can be linked to. */
  async listPracticeGames(tx: TenantTx) {
    const sets = (await listSetRows(tx, null))
      .map(toPracticeSet)
      .filter((set): set is PracticeSet => set !== null);
    const courses = await tx.$queryRaw<Array<{ id: string; title: string }>>`
      select id::text, title
      from courses
      where deleted_at is null
        -- Course templates are for copying, never for learners (S3.9).
        and coalesce(metadata_json->>'template', 'false') <> 'true'
      order by lower(title) asc, id asc
    `;
    return {
      data: {
        games: PRACTICE_GAMES.map((game) => {
          const mine = sets.filter((set) => set.game === game);
          return {
            game,
            setCount: mine.length,
            liveQuestionCount: mine
              .filter((set) => set.live)
              .reduce((sum, set) => sum + set.questionCount, 0),
          };
        }),
        sets,
        courses,
      },
    };
  },

  /**
   * Adds uploaded questions to a game as a new, live practice set: the
   * questions are published (imports start as drafts) and learners can play
   * them straight away (owner, 11 Dec 2026).
   */
  async createPracticeSet(tx: TenantTx, ctx: ServiceCtx, input: CreatePracticeSetBody) {
    if (input.courseId) await requireCourse(tx, input.courseId);

    const ordered = await checkAndPublish(tx, ctx, input.game, input.itemIds);

    const setId = randomUUID();
    await tx.$executeRaw`
      insert into item_collections (
        id, tenant_id, slug, title, collection_type, status, metadata_json, created_at, updated_at
      )
      values (
        ${setId}::uuid,
        ${ctx.tenantId}::uuid,
        ${`practice-${input.game}-${setId.slice(0, 8)}`},
        ${input.title},
        'deck',
        ${input.live === false ? "DRAFT" : "PUBLISHED"}::"PublishStatus",
        ${JSON.stringify({ practiceGame: input.game, courseId: input.courseId })}::jsonb,
        now(),
        now()
      )
    `;
    let position = 0;
    for (const itemId of ordered) {
      position += 1;
      await itemRegistryRepository.addItemToCollection(tx, {
        tenantId: ctx.tenantId,
        collectionId: setId,
        itemId,
        position,
      });
    }

    const set = await requireSet(tx, setId);
    await auditWriter.write(tx, auditActor(ctx), {
      action: "item_collection.created",
      target: { type: "item_collection", id: setId },
      before: null,
      after: set,
      metadata: { practiceGame: input.game, questionCount: ordered.length },
    });
    return { data: set };
  },

  /** Renames a set, links it to a course, or switches it on or off for learners. */
  async updatePracticeSet(
    tx: TenantTx,
    ctx: ServiceCtx,
    setId: string,
    input: UpdatePracticeSetBody,
  ) {
    const before = await requireSet(tx, setId);
    if (input.courseId) await requireCourse(tx, input.courseId);

    const courseId = input.courseId === undefined ? before.courseId : input.courseId;
    const status =
      input.live === undefined
        ? before.live
          ? "PUBLISHED"
          : "DRAFT"
        : input.live
          ? "PUBLISHED"
          : "DRAFT";
    await tx.$executeRaw`
      update item_collections
      set
        title = ${input.title ?? before.title},
        status = ${status}::"PublishStatus",
        metadata_json = coalesce(metadata_json, '{}'::jsonb)
          || jsonb_build_object('courseId', ${courseId}::text),
        updated_at = now()
      where id = ${setId}::uuid
    `;

    const after = await requireSet(tx, setId);
    await auditWriter.write(tx, auditActor(ctx), {
      action: "item_collection.updated",
      target: { type: "item_collection", id: setId },
      before,
      after,
      metadata: { practiceGame: after.game },
    });
    return { data: after };
  },

  /**
   * Adds more uploaded questions to a set that already exists. They are
   * published straight away, like a new set's; ones already in the set are
   * skipped.
   */
  async addPracticeSetQuestions(
    tx: TenantTx,
    ctx: ServiceCtx,
    setId: string,
    input: AddPracticeSetQuestionsBody,
  ) {
    const before = await requireSet(tx, setId);
    const ordered = await checkAndPublish(tx, ctx, before.game, input.itemIds);

    const existing = await tx.$queryRaw<Array<{ item_id: string }>>`
      select item_id::text from item_collection_items where collection_id = ${setId}::uuid
    `;
    const inSet = new Set(existing.map((row) => row.item_id));
    const toAdd = ordered.filter((itemId) => !inSet.has(itemId));
    let position = await itemRegistryRepository.maxCollectionPosition(tx, setId);
    for (const itemId of toAdd) {
      position += 1;
      await itemRegistryRepository.addItemToCollection(tx, {
        tenantId: ctx.tenantId,
        collectionId: setId,
        itemId,
        position,
      });
    }
    await tx.$executeRaw`update item_collections set updated_at = now() where id = ${setId}::uuid`;

    const after = await requireSet(tx, setId);
    await auditWriter.write(tx, auditActor(ctx), {
      action: "item_collection.updated",
      target: { type: "item_collection", id: setId },
      before,
      after,
      metadata: { practiceGame: after.game, questionsAdded: toAdd.length },
    });
    return { data: { set: after, added: toAdd.length } };
  },

  /**
   * A set's questions, with answer keys and how learners have done on each,
   * for previewing the set the way learners play it.
   */
  async listPracticeSetQuestions(tx: TenantTx, setId: string) {
    const set = await requireSet(tx, setId);
    const rows = await tx.$queryRaw<Array<{ item_id: string; answers: bigint; correct: bigint }>>`
      select
        ici.item_id::text,
        (select count(*) from practice_responses pr where pr.item_id = ici.item_id)::bigint
          as answers,
        (
          select count(*)
          from practice_responses pr
          where pr.item_id = ici.item_id and pr.is_correct
        )::bigint as correct
      from item_collection_items ici
      inner join items i
        on i.id = ici.item_id
       and i.deleted_at is null
       and i.status = 'PUBLISHED'::"PublishStatus"
      where ici.collection_id = ${setId}::uuid
      order by ici.position asc, ici.id asc
    `;
    const loaded = await itemRegistryRepository.loadItemsWithOptions(
      tx,
      rows.map((row) => row.item_id),
    );
    const questions = rows.flatMap((row) => {
      const entry = loaded.get(row.item_id);
      if (!entry) return [];
      const stem = readMetadata(entry.item.stem_json)["stem"];
      const answerKey = decodeExplanationJson(entry.item.explanation_json).answerKeyJson;
      return [
        {
          id: entry.item.id,
          itemTypeKey: entry.item.item_type_key,
          stem: typeof stem === "string" ? stem : "",
          answerKeyJson: readMetadata(answerKey),
          options: entry.options.map((option) => ({
            id: option.id,
            optionJson: option.option_json,
            isCorrect: option.is_correct ?? null,
            position: option.position,
          })),
          answers: Number(row.answers),
          correct: Number(row.correct),
        },
      ];
    });
    return { data: { set, questions } };
  },

  /**
   * Deletes a set and its questions. Questions learners have answered, or
   * that another set or a quiz uses, stay in the question bank.
   */
  async deletePracticeSet(tx: TenantTx, ctx: ServiceCtx, setId: string) {
    const before = await requireSet(tx, setId);
    const rows = await tx.$queryRaw<Array<{ item_id: string }>>`
      select item_id::text from item_collection_items where collection_id = ${setId}::uuid
    `;
    const itemIds = rows.map((row) => row.item_id);

    await tx.$executeRaw`delete from item_collection_items where collection_id = ${setId}::uuid`;
    await itemRegistryRepository.softDeleteCollection(tx, setId);
    await auditWriter.write(tx, auditActor(ctx), {
      action: "item_collection.deleted",
      target: { type: "item_collection", id: setId },
      before,
      after: { status: "ARCHIVED", deleted: true },
      metadata: { practiceGame: before.game },
    });

    let questionsDeleted = 0;
    for (let start = 0; start < itemIds.length; start += BULK_ITEM_STATUS_MAX) {
      const chunk = itemIds.slice(start, start + BULK_ITEM_STATUS_MAX);
      const result = await itemRegistryService.bulkDeleteItems(tx, ctx, { itemIds: chunk });
      questionsDeleted += result.data.deleted;
    }

    return {
      data: {
        id: setId,
        deleted: true as const,
        questionsDeleted,
        questionsKept: itemIds.length - questionsDeleted,
      },
    };
  },
};
