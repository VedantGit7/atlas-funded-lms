import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { withTenantTx } from "@atlas/db";
import { gamificationRepository } from "../../../backend/apps/api/src/server/gamification/gamification.repository";
import {
  listMyGamificationLedger,
  processGamificationSourceEvent,
  updateGamificationRules,
} from "../../../backend/apps/api/src/server/gamification/gamification.service";
import {
  adminCtx,
  authoringTenantTx,
  createGamificationFixture,
  learnerCtx,
} from "../../fixtures/gamification-fixture";

const describeWithDb =
  process.env["DATABASE_URL"] && process.env["PLATFORM_DATABASE_URL"] ? describe : describe.skip;

type Fixture = Awaited<ReturnType<typeof createGamificationFixture>>;

/** Finishes a round of `cards` answered cards and gives its XP. */
async function finishRound(fixture: Fixture, cards: number): Promise<void> {
  const asLearner = authoringTenantTx(fixture, fixture.learnerMembershipId);
  await withTenantTx(asLearner, async (tx) => {
    const sessionId = randomUUID();
    await tx.$executeRaw`
      insert into practice_sessions (id, tenant_id, membership_id, session_type, status)
      values (
        ${sessionId}::uuid,
        ${fixture.tenantId}::uuid,
        ${fixture.learnerMembershipId}::uuid,
        'swipe',
        'completed'
      )
    `;
    const item = await tx.$queryRaw<Array<{ id: string }>>`select id::text from items limit 1`;
    const itemId = item[0]?.id;
    if (!itemId) throw new Error("Expected a question in the fixture.");
    for (let card = 0; card < cards; card += 1) {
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
          '{"action":"known"}'::jsonb,
          true,
          ${randomUUID()}
        )
      `;
    }
    await processGamificationSourceEvent(tx, learnerCtx(fixture, "req_practice_xp"), {
      id: randomUUID(),
      eventType: "practice.session_completed",
      payload: {
        practiceSessionId: sessionId,
        membershipId: fixture.learnerMembershipId,
        collectionId: null,
        sessionType: "swipe",
      },
    });
  });
}

async function xpTotal(fixture: Fixture): Promise<number> {
  const profile = await withTenantTx(
    authoringTenantTx(fixture, fixture.learnerMembershipId),
    async (tx) => gamificationRepository.findProfileByMembership(tx, fixture.learnerMembershipId),
  );
  return profile?.xp_total ?? 0;
}

describeWithDb("practice XP (owner, 13 Dec 2026)", () => {
  it("gives 1 XP for each card answered, up to 50 a day", async () => {
    const fixture = await createGamificationFixture();

    await finishRound(fixture, 10);
    expect(await xpTotal(fixture)).toBe(10);

    await finishRound(fixture, 30);
    expect(await xpTotal(fixture)).toBe(40);

    // Only 10 are left for today.
    await finishRound(fixture, 30);
    expect(await xpTotal(fixture)).toBe(50);

    await finishRound(fixture, 2);
    expect(await xpTotal(fixture)).toBe(50);

    const asLearner = authoringTenantTx(fixture, fixture.learnerMembershipId);
    // The round past the limit still counts towards "finish N rounds" badges...
    const rounds = await withTenantTx(asLearner, async (tx) =>
      gamificationRepository.countLedgerByEventType(tx, {
        membershipId: fixture.learnerMembershipId,
        eventType: "practice.session_completed",
      }),
    );
    expect(rounds).toBe(4);

    // ...but isn't shown to the learner as "+0 XP".
    const ledger = await withTenantTx(asLearner, async (tx) =>
      listMyGamificationLedger(tx, learnerCtx(fixture, "req_practice_ledger"), { limit: 10 }),
    );
    expect(ledger.data.items.map((item) => item.points).sort((a, b) => a - b)).toEqual([
      10, 10, 30,
    ]);
  });

  it("treats the old saved default as the new one, and keeps a flat rule chosen since", async () => {
    const fixture = await createGamificationFixture();
    const saveRule = async (rule: { points: number; perCard?: boolean }) =>
      withTenantTx(authoringTenantTx(fixture, fixture.adminMembershipId), async (tx) =>
        updateGamificationRules(tx, adminCtx(fixture, "req_practice_rule"), {
          xpRules: [
            { key: "practice.session_completed", eventType: "practice.session_completed", ...rule },
          ],
        }),
      );

    const upgraded = await saveRule({ points: 8 });
    expect(upgraded.data.xpRules).toEqual([
      {
        key: "practice.session_completed",
        eventType: "practice.session_completed",
        points: 1,
        perCard: true,
        dailyMax: 50,
      },
    ]);

    await saveRule({ points: 8, perCard: false });
    await finishRound(fixture, 20);
    expect(await xpTotal(fixture)).toBe(8);
  });
});
