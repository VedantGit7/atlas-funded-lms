import { randomUUID } from "node:crypto";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { withTenantTx, type TenantTx } from "@atlas/db";

const gateway = vi.hoisted(() => ({ createCheckout: vi.fn() }));

// The payment gateway is the only external system: stand in for Stripe.
vi.mock("@atlas/domain/payments/payment-provider.registry", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  resolvePaymentProvider: vi.fn(async () => ({
    gatewayKey: "stripe",
    gatewayId: "gw-test",
    provider: { createCheckout: gateway.createCheckout, parseWebhook: vi.fn(), refund: vi.fn() },
  })),
}));

import {
  authoringTenantTx,
  createCertificateFixture,
  type CertificateFixture,
} from "../../fixtures/certificate-fixture";
import { fulfillPaidCourseOrderByExternalId } from "../../../backend/apps/api/src/server/sales-coupons/order-fulfillment.service";
import {
  changeCompetitionStatus,
  createCompetition,
  listParticipantsForAdmin,
} from "../../../backend/apps/api/src/server/trading-competitions/trading-competitions.admin.service";
import { achievementTitle } from "../../../backend/apps/api/src/server/trading-competitions/trading-competitions.awards";
import {
  completeCompetitionCheckout,
  planCompetitionCheckout,
} from "../../../backend/apps/api/src/server/trading-competitions/trading-competitions.checkout.service";
import {
  getMyCompetition,
  joinCompetition,
  placeMyOrder,
} from "../../../backend/apps/api/src/server/trading-competitions/trading-competitions.learner.service";
import {
  competitionSettingsSchema,
  placeOrderBodySchema,
  settingsFromTemplate,
  type CompetitionSettings,
} from "../../../backend/apps/api/src/server/trading-competitions/trading-competitions.schemas";

/**
 * Trading competitions, money and recognition: paying for a paid competition
 * through checkout and the gateway webhook, refunds flagged when an entry
 * can't be made, and certificates and badges issued when results are
 * confirmed. The gateway is a stand-in; everything else is Postgres.
 */

const suite =
  process.env["DATABASE_URL"] && process.env["PLATFORM_DATABASE_URL"] ? describe : describe.skip;

const noQualification = {
  minTradingDays: null,
  minClosedTrades: null,
  finishAboveStart: false,
  consistencyCapPercent: null,
  countedTradesLimit: null,
};

const learning = {
  rulesQuiz: false,
  mentorReviews: false,
  personalReport: true,
  reflectionRequired: false,
  copyToTradeJournal: false,
};

function settingsFor(
  startsAt: Date,
  endsAt: Date,
  change: Record<string, unknown> = {},
): CompetitionSettings {
  return competitionSettingsSchema.parse({
    ...settingsFromTemplate("beginner", { title: "Gold sprint", startsAt: startsAt.toISOString() }),
    endsAt: endsAt.toISOString(),
    qualification: noQualification,
    learning,
    ...change,
  });
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

suite("trading competition payments and awards", () => {
  let fixture: CertificateFixture;
  let host: string;
  const ctxFor = (membershipId: string) => ({
    tenantId: fixture.tenantId,
    actorMembershipId: membershipId,
    requestId: randomUUID(),
  });
  const as = <T>(membershipId: string, fn: (tx: TenantTx) => Promise<T>) =>
    withTenantTx(authoringTenantTx(fixture, membershipId), fn);
  const admin = () => fixture.adminMembershipId;
  const learner = () => fixture.learnerMembershipId;

  /** What the signed gateway webhook does once the learner has paid. */
  const webhookPaid = (paymentOrderId: string, amountCents: number, currency: string) =>
    as(admin(), (tx) =>
      fulfillPaidCourseOrderByExternalId(tx, ctxFor(admin()), {
        externalId: `cs_${paymentOrderId}`,
        amountCents,
        currency,
      }),
    );

  const checkout = async (
    competitionId: string,
    membershipId: string,
    nickname: string,
    teamKey?: string,
  ) => {
    const plan = await as(membershipId, (tx) =>
      planCompetitionCheckout(tx, ctxFor(membershipId), competitionId, {
        nickname,
        acceptRules: true,
        ...(teamKey ? { teamKey } : {}),
        successUrl: `https://${host}/competitions/${competitionId}?paid=1`,
        cancelUrl: `https://${host}/competitions/${competitionId}`,
      }),
    );
    return completeCompetitionCheckout(plan, ctxFor(membershipId));
  };

  beforeAll(async () => {
    fixture = await createCertificateFixture();
    host = `academy-${fixture.slug}.example`;
    await as(admin(), async (tx) => {
      await tx.$executeRaw`
        insert into tenant_domains (id, tenant_id, hostname, type, status, updated_at)
        values (${randomUUID()}::uuid, ${fixture.tenantId}::uuid, ${host}, 'CUSTOM', 'ACTIVE', now())
      `;
    });
  });

  beforeEach(() => {
    gateway.createCheckout.mockReset();
    gateway.createCheckout.mockImplementation(async (input: { paymentOrderId: string }) => ({
      externalId: `cs_${input.paymentOrderId}`,
      checkoutUrl: `https://checkout.stripe.test/${input.paymentOrderId}`,
    }));
  });

  it("sells a paid entry through checkout and makes it when the payment arrives", async () => {
    const startsAt = new Date(Date.now() - 60_000);
    const settings = settingsFor(startsAt, new Date(Date.now() + 86_400_000), {
      entryType: "paid",
      priceCents: 49_900,
      currency: "INR",
      // A team competition: the chosen team travels with the order (migration 140).
      teams: {
        enabled: true,
        list: [
          { key: "batch_a", name: "Batch A" },
          { key: "batch_b", name: "Batch B" },
        ],
        learnersChoose: true,
        minMembers: 1,
        ranking: "average_score",
        podiumPlaces: 1,
      },
    });
    const created = await as(admin(), (tx) => createCompetition(tx, ctxFor(admin()), settings));
    const id = created.data.id;
    await as(admin(), (tx) =>
      changeCompetitionStatus(tx, ctxFor(admin()), id, { action: "publish" }),
    );

    // A paid competition can't be joined for free.
    await expect(
      as(learner(), (tx) =>
        joinCompetition(tx, ctxFor(learner()), id, { nickname: "Aurum", acceptRules: true }),
      ),
    ).rejects.toThrow(/needs to be bought/);

    await expect(checkout(id, learner(), "Aurum")).rejects.toThrow(/Choose your team/);
    const first = await checkout(id, learner(), "Aurum", "batch_b");
    expect(first.data).toMatchObject({ priceCents: 49_900, currency: "INR" });
    expect(first.data.checkoutUrl).toContain("checkout.stripe.test");
    expect(gateway.createCheckout).toHaveBeenCalledTimes(1);
    expect(gateway.createCheckout.mock.calls[0]?.[0]).toMatchObject({
      courseTitle: "Gold sprint",
      metadata: { competitionId: id },
    });

    // A second click reuses the open order and its session.
    const again = await checkout(id, learner(), "Aurum", "batch_b");
    expect(again.data.paymentOrderId).toBe(first.data.paymentOrderId);
    expect(gateway.createCheckout).toHaveBeenCalledTimes(1);

    const waiting = await as(learner(), (tx) => getMyCompetition(tx, ctxFor(learner()), id));
    expect(waiting.data.eligibility).toBe("payment_pending");

    // A webhook reporting the wrong amount changes nothing.
    expect(await webhookPaid(first.data.paymentOrderId, 100, first.data.currency)).toBeNull();

    const paid = await webhookPaid(
      first.data.paymentOrderId,
      first.data.totalCents,
      first.data.currency,
    );
    expect(paid).toMatchObject({ created: true, paymentOrderId: first.data.paymentOrderId });
    // Replayed webhooks are harmless.
    expect(
      await webhookPaid(first.data.paymentOrderId, first.data.totalCents, first.data.currency),
    ).toMatchObject({
      created: false,
    });

    const joined = await as(learner(), (tx) => getMyCompetition(tx, ctxFor(learner()), id));
    expect(joined.data).toMatchObject({
      eligibility: "joined",
      myEntry: { nickname: "Aurum", status: "active", teamKey: "batch_b" },
    });
    const order = await as(
      admin(),
      (tx) =>
        tx.$queryRaw<
          Array<{
            status: string;
            product_type: string;
            invoice_number: string | null;
            metadata_json: Record<string, unknown>;
          }>
        >`
        select status, product_type, invoice_number, metadata_json
        from payment_orders where id = ${first.data.paymentOrderId}::uuid`,
    );
    expect(order[0]).toMatchObject({ status: "paid", product_type: "trading_competition" });
    expect(order[0]?.invoice_number).toBeTruthy();
    expect(order[0]?.metadata_json["participantId"]).toBe(joined.data.myEntry?.participantId);

    // Paying again for an entry they already have is refused before payment.
    await expect(checkout(id, learner(), "Aurum again", "batch_a")).rejects.toThrow(
      /already joined/,
    );

    // Cancelling marks every paid entry for a refund.
    const cancelled = await as(admin(), (tx) =>
      changeCompetitionStatus(tx, ctxFor(admin()), id, { action: "cancel" }),
    );
    expect(cancelled.data.status).toBe("cancelled");
    const flagged = await as(
      admin(),
      (tx) =>
        tx.$queryRaw<Array<{ reason: string | null }>>`
        select metadata_json->'refundRequired'->>'reason' as reason
        from payment_orders where id = ${first.data.paymentOrderId}::uuid`,
    );
    expect(flagged[0]?.reason).toBe("The academy cancelled the competition.");
  });

  it("keeps the money and flags a refund when the entry can no longer be made", async () => {
    const settings = settingsFor(
      new Date(Date.now() + 86_400_000),
      new Date(Date.now() + 8 * 86_400_000),
      {
        entryType: "paid",
        priceCents: 1_000,
        currency: "USD",
      },
    );
    const created = await as(admin(), (tx) => createCompetition(tx, ctxFor(admin()), settings));
    const id = created.data.id;
    await as(admin(), (tx) =>
      changeCompetitionStatus(tx, ctxFor(admin()), id, { action: "publish" }),
    );

    const open = await checkout(id, fixture.instructorMembershipId, "Late payer");
    await as(admin(), (tx) =>
      changeCompetitionStatus(tx, ctxFor(admin()), id, { action: "cancel" }),
    );

    const paid = await webhookPaid(
      open.data.paymentOrderId,
      open.data.totalCents,
      open.data.currency,
    );
    expect(paid).toMatchObject({ created: false });
    const rows = await as(
      admin(),
      (tx) =>
        tx.$queryRaw<Array<{ status: string; reason: string | null }>>`
        select status, metadata_json->'refundRequired'->>'reason' as reason
        from payment_orders where id = ${open.data.paymentOrderId}::uuid`,
    );
    expect(rows[0]).toEqual({
      status: "paid",
      reason: "The competition was cancelled before the payment arrived.",
    });
  });

  it("issues certificates and badges when the results are confirmed", async () => {
    const badgeId = randomUUID();
    await as(
      admin(),
      (tx) =>
        tx.$executeRaw`
        insert into badges (id, tenant_id, key, name, icon_key, criteria_json, status, created_at, updated_at)
        values (${badgeId}::uuid, ${fixture.tenantId}::uuid, ${`gold-podium-${badgeId.slice(0, 8)}`}, 'Gold podium',
                'trophy', '{}'::jsonb, 'ACTIVE', now(), now())
      `,
    );
    const endsAt = new Date(Date.now() + 5_000);
    const base = settingsFor(new Date(Date.now() - 60_000), endsAt);
    const settings = competitionSettingsSchema.parse({
      ...base,
      awards: {
        ...base.awards,
        winnerCertificateTemplateId: fixture.publishedTemplateId,
        participationCertificateTemplateId: fixture.publishedTemplateId,
        badgeIds: { ...base.awards.badgeIds, podium: badgeId },
      },
    });
    const created = await as(admin(), (tx) => createCompetition(tx, ctxFor(admin()), settings));
    const id = created.data.id;
    await as(admin(), (tx) =>
      changeCompetitionStatus(tx, ctxFor(admin()), id, { action: "publish" }),
    );

    // The learner has a name on their profile; the instructor has none, so
    // their certificates can't be issued and are reported instead.
    const joined = await as(learner(), (tx) =>
      joinCompetition(tx, ctxFor(learner()), id, { nickname: "Aurum", acceptRules: true }),
    );
    await as(fixture.instructorMembershipId, (tx) =>
      joinCompetition(tx, ctxFor(fixture.instructorMembershipId), id, {
        nickname: "Bullion",
        acceptRules: true,
      }),
    );
    const bid = joined.data.market.quote?.bid ?? 4000;
    await as(learner(), (tx) =>
      placeMyOrder(
        tx,
        ctxFor(learner()),
        id,
        placeOrderBodySchema.parse({ side: "buy", lots: 0.01, stopLoss: bid - 20 }),
      ),
    );

    await sleep(Math.max(0, endsAt.getTime() - Date.now() + 1_500));
    const finalised = await as(admin(), (tx) =>
      changeCompetitionStatus(tx, ctxFor(admin()), id, { action: "finalise" }),
    );
    expect(finalised.data.status).toBe("final");
    expect(finalised.issued).not.toBeNull();
    const issued = finalised.issued;
    // Learner: podium, rule-perfect and participation certificates, and the podium badge.
    expect(issued?.badges).toBeGreaterThanOrEqual(1);
    expect(issued?.certificates).toBe(3);
    expect(issued?.problems.length).toBeGreaterThan(0);
    for (const problem of issued?.problems ?? []) {
      expect(problem.nickname).toBe("Bullion");
    }

    const entries = await as(admin(), (tx) => listParticipantsForAdmin(tx, id));
    const aurum = entries.data.items.find((item) => item.nickname === "Aurum");
    expect(aurum?.awards.length).toBe(3);
    for (const award of aurum?.awards ?? []) expect(award.certificateId).not.toBeNull();
    const podium = aurum?.awards.find((award) => award.key === "podium");
    expect(podium?.badgeAwardId).not.toBeNull();

    const certificates = await as(
      admin(),
      (tx) =>
        tx.$queryRaw<Array<{ course_title: string | null; source: string | null }>>`
        select course_title, metadata_json->'source'->>'type' as source
        from certificates where membership_id = ${learner()}::uuid
          and metadata_json->'source'->>'id' = ${id}
        order by course_title`,
    );
    expect(certificates.map((certificate) => certificate.course_title)).toEqual(
      [
        achievementTitle("Gold sprint", "podium", podium?.place ?? 1),
        achievementTitle("Gold sprint", "participation", null),
        achievementTitle("Gold sprint", "rule_perfect", null),
      ].sort(),
    );
    expect(new Set(certificates.map((certificate) => certificate.source))).toEqual(
      new Set(["trading_competition"]),
    );

    // Issuing again only fills the gaps, and never doubles up.
    const retry = await as(admin(), (tx) =>
      changeCompetitionStatus(tx, ctxFor(admin()), id, { action: "issue_awards" }),
    );
    expect(retry.issued?.certificates).toBe(0);
    expect(retry.issued?.problems.length).toBe(issued?.problems.length);
  }, 60_000);
});
