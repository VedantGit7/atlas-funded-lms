import { describe, expect, it } from "vitest";
import { withTenantTx } from "@atlas/db";
import {
  changeCompetitionStatus,
  createCompetition,
  getCompetitionForAdmin,
  listCompetitionsForAdmin,
  listParticipantsForAdmin,
  previewMarket,
  reviewParticipant,
  updateCompetition,
} from "../../backend/apps/api/src/server/trading-competitions/trading-competitions.admin.service";
import {
  closeMyPosition,
  getLeaderboard,
  getMyAccount,
  getMyCompetition,
  joinCompetition,
  listMyCompetitions,
  placeMyOrder,
} from "../../backend/apps/api/src/server/trading-competitions/trading-competitions.learner.service";
import {
  competitionSettingsSchema,
  placeOrderBodySchema,
  settingsFromTemplate,
} from "../../backend/apps/api/src/server/trading-competitions/trading-competitions.schemas";
import { createTenantIsolationFixture, tenantCtx } from "./tenant-isolation-fixture";

/**
 * Trading competitions (migration 139): a member of one academy can't see,
 * change, join or trade in another academy's competition, even with its id.
 */

const describeWithDb =
  process.env["DATABASE_URL"] && process.env["PLATFORM_DATABASE_URL"] ? describe : describe.skip;

describeWithDb("trading competitions tenant isolation", () => {
  it("keeps one academy's competitions, entries and trades out of another's reach", async () => {
    const { tenantA, tenantB } = await createTenantIsolationFixture();
    const ctxA = tenantCtx(tenantA);
    const ctxB = tenantCtx(tenantB);
    const settings = competitionSettingsSchema.parse({
      ...settingsFromTemplate("beginner", {
        title: "Gold week",
        startsAt: new Date(Date.now() - 3_600_000).toISOString(),
      }),
      learning: {
        rulesQuiz: false,
        mentorReviews: false,
        personalReport: true,
        reflectionRequired: false,
        copyToTradeJournal: false,
      },
    });

    const created = await withTenantTx(ctxA, (tx) => createCompetition(tx, ctxA, settings));
    const id = created.data.id;
    await withTenantTx(ctxA, (tx) => changeCompetitionStatus(tx, ctxA, id, { action: "publish" }));
    const joined = await withTenantTx(ctxA, (tx) =>
      joinCompetition(tx, ctxA, id, { nickname: "GoldLearner", acceptRules: true }),
    );
    const bid = joined.data.market.quote?.bid ?? 4000;
    // 0.05 lots with a $20 stop risks about $100, inside the 2% risk rule.
    const order = placeOrderBodySchema.parse({ side: "buy", lots: 0.05, stopLoss: bid - 20 });
    const traded = await withTenantTx(ctxA, (tx) => placeMyOrder(tx, ctxA, id, order));
    const participantId = traded.data.account.participantId;
    const positionId = traded.data.account.positions[0]?.id ?? "p1";

    const notFound = /Competition not found/;
    await expect(withTenantTx(ctxB, (tx) => getCompetitionForAdmin(tx, id))).rejects.toThrow(
      notFound,
    );
    await expect(
      withTenantTx(ctxB, (tx) => updateCompetition(tx, ctxB, id, settings)),
    ).rejects.toThrow(notFound);
    await expect(
      withTenantTx(ctxB, (tx) => changeCompetitionStatus(tx, ctxB, id, { action: "cancel" })),
    ).rejects.toThrow(notFound);
    await expect(withTenantTx(ctxB, (tx) => previewMarket(tx, id))).rejects.toThrow(notFound);
    await expect(withTenantTx(ctxB, (tx) => listParticipantsForAdmin(tx, id))).rejects.toThrow(
      notFound,
    );
    await expect(
      withTenantTx(ctxB, (tx) =>
        reviewParticipant(tx, ctxB, id, participantId, { disqualify: { reason: "Test" } }),
      ),
    ).rejects.toThrow(notFound);
    await expect(withTenantTx(ctxB, (tx) => getMyCompetition(tx, ctxB, id))).rejects.toThrow(
      notFound,
    );
    await expect(
      withTenantTx(ctxB, (tx) =>
        joinCompetition(tx, ctxB, id, { nickname: "Intruder", acceptRules: true }),
      ),
    ).rejects.toThrow(notFound);
    await expect(withTenantTx(ctxB, (tx) => getMyAccount(tx, ctxB, id))).rejects.toThrow(notFound);
    await expect(withTenantTx(ctxB, (tx) => placeMyOrder(tx, ctxB, id, order))).rejects.toThrow(
      notFound,
    );
    await expect(
      withTenantTx(ctxB, (tx) => closeMyPosition(tx, ctxB, id, positionId)),
    ).rejects.toThrow(notFound);
    await expect(withTenantTx(ctxB, (tx) => getLeaderboard(tx, ctxB, id))).rejects.toThrow(
      notFound,
    );

    const adminListB = await withTenantTx(ctxB, (tx) => listCompetitionsForAdmin(tx));
    expect(adminListB.data.items.map((item) => item.id)).not.toContain(id);
    const learnerListB = await withTenantTx(ctxB, (tx) => listMyCompetitions(tx, ctxB));
    expect(learnerListB.data.items.map((item) => item.id)).not.toContain(id);

    for (const table of [
      "trading_competitions",
      "trading_competition_participants",
      "trading_competition_trades",
      "trading_competition_awards",
    ] as const) {
      const rows = await withTenantTx(ctxB, (tx) =>
        tx.$queryRawUnsafe<Array<{ id: string }>>(
          `select id::text from ${table} where tenant_id = $1::uuid`,
          tenantA.tenantId,
        ),
      );
      expect(rows, table).toHaveLength(0);
    }

    // Tenant A's competition and entry are untouched.
    const own = await withTenantTx(ctxA, (tx) => getCompetitionForAdmin(tx, id));
    expect(own.data).toMatchObject({ status: "live", counts: { participants: 1 } });
    const account = await withTenantTx(ctxA, (tx) => getMyAccount(tx, ctxA, id));
    expect(account.data.positions).toHaveLength(1);
  });
});
