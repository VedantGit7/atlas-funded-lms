import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { withTenantTx } from "@atlas/db";
import { practiceGamesService } from "../../../backend/apps/api/src/server/practice-games/practice-games.service";
import {
  getDueQueue,
  startPracticeSession,
  submitPracticeResponse,
} from "../../../backend/apps/api/src/server/practice/practice.service";
import {
  adminCtx,
  authoringTenantTx,
  createPracticeFixture,
  learnerCtx,
  type PracticeFixture,
} from "../../fixtures/practice-fixture";

const describeWithDb =
  process.env["DATABASE_URL"] && process.env["PLATFORM_DATABASE_URL"] ? describe : describe.skip;

/** Draft questions, as an upload leaves them before they join a game. */
async function insertDraftItems(
  fixture: PracticeFixture,
  type: "swipe" | "mcq_single",
  count: number,
): Promise<string[]> {
  const ids = Array.from({ length: count }, () => randomUUID());
  await withTenantTx(authoringTenantTx(fixture), async (tx) => {
    for (const [index, id] of ids.entries()) {
      const answer = type === "swipe" ? { direction: "right" } : { correctOptionKeys: ["A"] };
      await tx.$executeRaw`
        insert into items (
          id, tenant_id, item_type_key, stem_json, explanation_json, status, tags,
          created_by_membership_id, created_at, updated_at
        )
        values (
          ${id}::uuid,
          ${fixture.tenantId}::uuid,
          ${type},
          ${JSON.stringify({ stem: `Practice games ${type} ${index + 1}` })}::jsonb,
          ${JSON.stringify({ answerKey: answer })}::jsonb,
          'DRAFT'::"PublishStatus",
          ${[] as string[]}::text[],
          ${fixture.instructorMembershipId}::uuid,
          now(),
          now()
        )
      `;
    }
  });
  return ids;
}

async function visibleDeckIds(fixture: PracticeFixture): Promise<string[]> {
  const queue = await withTenantTx(
    authoringTenantTx(fixture, fixture.learnerMembershipId),
    async (tx) => getDueQueue(tx, learnerCtx(fixture), { limit: 20 }),
  );
  return queue.data.availableDecks.map((deck) => deck.collectionId);
}

describeWithDb("practice games (owner, 11 Dec 2026)", () => {
  it("adds an upload to a game as a live set and publishes its questions", async () => {
    const fixture = await createPracticeFixture();
    const itemIds = await insertDraftItems(fixture, "swipe", 2);

    const created = await withTenantTx(
      authoringTenantTx(fixture, fixture.adminMembershipId),
      async (tx) =>
        practiceGamesService.createPracticeSet(tx, adminCtx(fixture), {
          game: "swipe",
          title: "Risk basics",
          courseId: null,
          itemIds,
        }),
    );

    expect(created.data).toMatchObject({
      title: "Risk basics",
      game: "swipe",
      courseId: null,
      live: true,
      questionCount: 2,
    });

    const statuses = await withTenantTx(
      authoringTenantTx(fixture),
      async (tx) =>
        tx.$queryRaw<Array<{ status: string }>>`
        select status::text from items where id = any(${itemIds}::uuid[])
      `,
    );
    expect(statuses.map((row) => row.status)).toEqual(["PUBLISHED", "PUBLISHED"]);

    const listed = await withTenantTx(
      authoringTenantTx(fixture, fixture.adminMembershipId),
      async (tx) => practiceGamesService.listPracticeGames(tx),
    );
    const swipe = listed.data.games.find((game) => game.game === "swipe");
    expect(swipe?.setCount).toBe(1);
    expect(swipe?.liveQuestionCount).toBe(2);

    const decks = await withTenantTx(
      authoringTenantTx(fixture, fixture.learnerMembershipId),
      async (tx) => getDueQueue(tx, learnerCtx(fixture), { limit: 20 }),
    );
    const deck = decks.data.availableDecks.find(
      (option) => option.collectionId === created.data.id,
    );
    expect(deck?.games).toEqual(["swipe"]);
    expect(deck?.courseId).toBeNull();
  });

  it("refuses questions of a type the game can't play", async () => {
    const fixture = await createPracticeFixture();
    const itemIds = await insertDraftItems(fixture, "mcq_single", 1);

    await expect(
      withTenantTx(authoringTenantTx(fixture, fixture.adminMembershipId), async (tx) =>
        practiceGamesService.createPracticeSet(tx, adminCtx(fixture), {
          game: "swipe",
          title: "Wrong type",
          courseId: null,
          itemIds,
        }),
      ),
    ).rejects.toMatchObject({ status: 400 });
  });

  it("shows a course's set only to learners enrolled in that course", async () => {
    const fixture = await createPracticeFixture();
    const itemIds = await insertDraftItems(fixture, "swipe", 1);

    const created = await withTenantTx(
      authoringTenantTx(fixture, fixture.adminMembershipId),
      async (tx) =>
        practiceGamesService.createPracticeSet(tx, adminCtx(fixture), {
          game: "swipe",
          title: "Course only",
          courseId: fixture.draftCourseId,
          itemIds,
        }),
    );

    expect(await visibleDeckIds(fixture)).not.toContain(created.data.id);

    await withTenantTx(authoringTenantTx(fixture), async (tx) => {
      await tx.$executeRaw`
        insert into enrollments (id, tenant_id, course_id, membership_id, status, enrolled_at)
        values (
          ${randomUUID()}::uuid,
          ${fixture.tenantId}::uuid,
          ${fixture.draftCourseId}::uuid,
          ${fixture.learnerMembershipId}::uuid,
          'active',
          now()
        )
      `;
    });

    expect(await visibleDeckIds(fixture)).toContain(created.data.id);
    // The deck carries its course, so the course page can link to it.
    const queue = await withTenantTx(
      authoringTenantTx(fixture, fixture.learnerMembershipId),
      async (tx) => getDueQueue(tx, learnerCtx(fixture), { limit: 20 }),
    );
    expect(
      queue.data.availableDecks.find((deck) => deck.collectionId === created.data.id)?.courseId,
    ).toBe(fixture.draftCourseId);
  });

  it("keeps a new set hidden when it is uploaded to preview first", async () => {
    const fixture = await createPracticeFixture();
    const itemIds = await insertDraftItems(fixture, "swipe", 1);
    const created = await withTenantTx(
      authoringTenantTx(fixture, fixture.adminMembershipId),
      async (tx) =>
        practiceGamesService.createPracticeSet(tx, adminCtx(fixture), {
          game: "swipe",
          title: "Preview first",
          courseId: null,
          itemIds,
          live: false,
        }),
    );
    expect(created.data.live).toBe(false);
    expect(await visibleDeckIds(fixture)).not.toContain(created.data.id);

    const preview = await withTenantTx(
      authoringTenantTx(fixture, fixture.adminMembershipId),
      async (tx) => practiceGamesService.listPracticeSetQuestions(tx, created.data.id),
    );
    expect(preview.data.questions).toHaveLength(1);
  });

  it.each(["collection", "due"] as const)(
    "works through every card of a set before repeating any (%s)",
    async (mode) => {
      const fixture = await createPracticeFixture();
      const itemIds = await insertDraftItems(fixture, "swipe", 12);
      const created = await withTenantTx(
        authoringTenantTx(fixture, fixture.adminMembershipId),
        async (tx) =>
          practiceGamesService.createPracticeSet(tx, adminCtx(fixture), {
            game: "swipe",
            title: "Long set",
            courseId: null,
            itemIds,
          }),
      );

      const playRound = async (): Promise<string[]> => {
        const asLearner = authoringTenantTx(fixture, fixture.learnerMembershipId);
        const started = await withTenantTx(asLearner, async (tx) =>
          startPracticeSession(
            tx,
            learnerCtx(fixture),
            {
              mode,
              engine: "swipe",
              maxItems: 4,
              ...(mode === "collection" ? { collectionId: created.data.id } : {}),
            },
            randomUUID(),
          ),
        );
        const played: string[] = [];
        let card = started.data.card;
        while (card) {
          const itemId = card.itemId;
          played.push(itemId);
          // An answered card is next due for review tomorrow at the earliest.
          const answered = await withTenantTx(asLearner, async (tx) =>
            submitPracticeResponse(
              tx,
              learnerCtx(fixture),
              started.data.session.id,
              { itemId, action: "known" },
              randomUUID(),
            ),
          );
          card = answered.data.nextCard;
        }
        return played;
      };

      const rounds = [await playRound(), await playRound(), await playRound()];
      expect(rounds.map((round) => round.length)).toEqual([4, 4, 4]);
      expect(new Set(rounds.flat()).size).toBe(12);
      // The game tile also draws on the fixture's own deck; the set alone doesn't.
      if (mode === "collection") expect(rounds.flat().sort()).toEqual([...itemIds].sort());

      // Every card has been seen; a further round repeats some instead of failing.
      expect(await playRound()).toHaveLength(4);
    },
  );

  it("hides a set that is switched off and shows it again when switched on", async () => {
    const fixture = await createPracticeFixture();
    const itemIds = await insertDraftItems(fixture, "swipe", 1);
    const created = await withTenantTx(
      authoringTenantTx(fixture, fixture.adminMembershipId),
      async (tx) =>
        practiceGamesService.createPracticeSet(tx, adminCtx(fixture), {
          game: "swipe",
          title: "Switchable",
          courseId: null,
          itemIds,
        }),
    );

    await withTenantTx(authoringTenantTx(fixture, fixture.adminMembershipId), async (tx) =>
      practiceGamesService.updatePracticeSet(tx, adminCtx(fixture), created.data.id, {
        live: false,
      }),
    );
    expect(await visibleDeckIds(fixture)).not.toContain(created.data.id);

    await withTenantTx(authoringTenantTx(fixture, fixture.adminMembershipId), async (tx) =>
      practiceGamesService.updatePracticeSet(tx, adminCtx(fixture), created.data.id, {
        live: true,
      }),
    );
    expect(await visibleDeckIds(fixture)).toContain(created.data.id);
  });

  it("deleting a set removes it and its unanswered questions", async () => {
    const fixture = await createPracticeFixture();
    const itemIds = await insertDraftItems(fixture, "swipe", 2);
    const created = await withTenantTx(
      authoringTenantTx(fixture, fixture.adminMembershipId),
      async (tx) =>
        practiceGamesService.createPracticeSet(tx, adminCtx(fixture), {
          game: "swipe",
          title: "Undo me",
          courseId: null,
          itemIds,
        }),
    );

    const deleted = await withTenantTx(
      authoringTenantTx(fixture, fixture.adminMembershipId),
      async (tx) => practiceGamesService.deletePracticeSet(tx, adminCtx(fixture), created.data.id),
    );
    expect(deleted.data).toMatchObject({ id: created.data.id, deleted: true, questionsDeleted: 2 });
    expect(await visibleDeckIds(fixture)).not.toContain(created.data.id);

    const remaining = await withTenantTx(
      authoringTenantTx(fixture),
      async (tx) =>
        tx.$queryRaw<Array<{ id: string }>>`
        select id::text from items where id = any(${itemIds}::uuid[]) and deleted_at is null
      `,
    );
    expect(remaining).toHaveLength(0);
  });

  it("never serves published questions that are in no practice set", async () => {
    const fixture = await createPracticeFixture();
    // A quiz question: published in the bank but in no deck.
    const [quizItemId] = await insertDraftItems(fixture, "mcq_single", 1);
    await withTenantTx(authoringTenantTx(fixture), async (tx) => {
      await tx.$executeRaw`
        update items set status = 'PUBLISHED'::"PublishStatus" where id = ${quizItemId}::uuid
      `;
    });

    await expect(
      withTenantTx(authoringTenantTx(fixture, fixture.learnerMembershipId), async (tx) =>
        startPracticeSession(
          tx,
          learnerCtx(fixture),
          { mode: "due", engine: "learn", maxItems: 5 },
          `idem-practice-games-${randomUUID()}`,
        ),
      ),
    ).rejects.toMatchObject({ status: expect.any(Number) });
  });

  it("adds more questions to a set, publishing them and skipping ones already in it", async () => {
    const fixture = await createPracticeFixture();
    const [first] = await insertDraftItems(fixture, "swipe", 1);
    if (!first) throw new Error("no item");
    const created = await withTenantTx(
      authoringTenantTx(fixture, fixture.adminMembershipId),
      async (tx) =>
        practiceGamesService.createPracticeSet(tx, adminCtx(fixture), {
          game: "swipe",
          title: "Growing set",
          courseId: null,
          itemIds: [first],
        }),
    );
    const more = await insertDraftItems(fixture, "swipe", 2);

    const result = await withTenantTx(
      authoringTenantTx(fixture, fixture.adminMembershipId),
      async (tx) =>
        practiceGamesService.addPracticeSetQuestions(tx, adminCtx(fixture), created.data.id, {
          itemIds: [first, ...more],
        }),
    );
    expect(result.data.added).toBe(2);
    expect(result.data.set.questionCount).toBe(3);

    const statuses = await withTenantTx(
      authoringTenantTx(fixture),
      async (tx) =>
        tx.$queryRaw<Array<{ status: string }>>`
        select status::text from items where id = any(${more}::uuid[])
      `,
    );
    expect(statuses.map((row) => row.status)).toEqual(["PUBLISHED", "PUBLISHED"]);

    const wrongType = await insertDraftItems(fixture, "mcq_single", 1);
    await expect(
      withTenantTx(authoringTenantTx(fixture, fixture.adminMembershipId), async (tx) =>
        practiceGamesService.addPracticeSetQuestions(tx, adminCtx(fixture), created.data.id, {
          itemIds: wrongType,
        }),
      ),
    ).rejects.toMatchObject({ status: 400 });
  });

  it("reports how learners did on a set and on each question, for the preview", async () => {
    const fixture = await createPracticeFixture();
    const itemIds = await insertDraftItems(fixture, "swipe", 2);
    const [first, second] = itemIds;
    if (!first || !second) throw new Error("no items");
    const created = await withTenantTx(
      authoringTenantTx(fixture, fixture.adminMembershipId),
      async (tx) =>
        practiceGamesService.createPracticeSet(tx, adminCtx(fixture), {
          game: "swipe",
          title: "Scored set",
          courseId: null,
          itemIds,
        }),
    );
    expect(created.data.stats).toEqual({ learners: 0, answers: 0, correct: 0 });

    // One learner answers the first card twice (right, then wrong) and the second once (right).
    await withTenantTx(authoringTenantTx(fixture), async (tx) => {
      const sessionId = randomUUID();
      await tx.$executeRaw`
        insert into practice_sessions (id, tenant_id, membership_id, collection_id, session_type, status)
        values (
          ${sessionId}::uuid,
          ${fixture.tenantId}::uuid,
          ${fixture.learnerMembershipId}::uuid,
          ${created.data.id}::uuid,
          'swipe',
          'started'
        )
      `;
      for (const [itemId, isCorrect] of [
        [first, true],
        [first, false],
        [second, true],
      ] as const) {
        await tx.$executeRaw`
          insert into practice_responses (
            id, tenant_id, practice_session_id, membership_id, item_id, response_json,
            is_correct, idempotency_key
          )
          values (
            ${randomUUID()}::uuid,
            ${fixture.tenantId}::uuid,
            ${sessionId}::uuid,
            ${fixture.learnerMembershipId}::uuid,
            ${itemId}::uuid,
            '{}'::jsonb,
            ${isCorrect},
            ${randomUUID()}
          )
        `;
      }
    });

    const listed = await withTenantTx(
      authoringTenantTx(fixture, fixture.adminMembershipId),
      async (tx) => practiceGamesService.listPracticeGames(tx),
    );
    expect(listed.data.sets.find((set) => set.id === created.data.id)?.stats).toEqual({
      learners: 1,
      answers: 3,
      correct: 2,
    });

    const preview = await withTenantTx(
      authoringTenantTx(fixture, fixture.adminMembershipId),
      async (tx) => practiceGamesService.listPracticeSetQuestions(tx, created.data.id),
    );
    expect(preview.data.questions).toHaveLength(2);
    expect(preview.data.questions[0]).toMatchObject({
      id: first,
      itemTypeKey: "swipe",
      stem: "Practice games swipe 1",
      answerKeyJson: { direction: "right" },
      answers: 2,
      correct: 1,
    });
    expect(preview.data.questions[1]).toMatchObject({ id: second, answers: 1, correct: 1 });
  });
});
