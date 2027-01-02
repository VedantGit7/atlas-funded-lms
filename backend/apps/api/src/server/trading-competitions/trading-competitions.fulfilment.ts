import { auditWriter } from "@atlas/audit";
import { AtlasHttpError } from "@atlas/core/http/errors";
import type { TenantTx } from "@atlas/db";
import { structuredLogger } from "@atlas/observability/logger";
import { allocateInvoiceNumber } from "../sales-coupons/invoice-number";
import { createEntry } from "./trading-competitions.learner.service";
import { tradingCompetitionsRepository as repository } from "./trading-competitions.repository";
import { effectiveStatus, rowSettings, withCurrentStatus } from "./trading-competitions.results";

/**
 * Fulfilling a paid competition entry once the gateway webhook confirms the
 * payment (called from order-fulfillment.service.ts, which has already
 * matched the order by its gateway reference and checked the amount).
 *
 * The money has been taken, so the order is always marked paid. If the entry
 * can no longer be made (the competition was cancelled or has ended, is full,
 * or the learner is already in it), the order is marked for a refund, audited
 * and logged at error level for whoever handles refunds. Refunds are never
 * sent automatically.
 */

export const COMPETITION_CHECKOUT_KIND = "trading_competition_checkout";

export type CompetitionCheckoutMetadata = {
  kind: typeof COMPETITION_CHECKOUT_KIND;
  competitionId: string;
  competitionTitle: string;
  productTitle: string;
  productType: "trading_competition";
  nickname: string;
  quizPassed: boolean;
  /** The team the learner chose, in a team competition. */
  teamKey?: string | null;
  originalAmountCents: number;
  taxAmountCents: number;
  finalAmountCents: number;
  fulfillmentApplied?: boolean;
  participantId?: string;
};

type PaidOrder = {
  id: string;
  membership_id: string | null;
  amount_cents: number;
  currency: string;
  status: string;
  metadata_json: unknown;
  invoice_number: string | null;
};

type AuditCtx = { tenantId: string; actorMembershipId: string; requestId: string };

export function isCompetitionCheckoutOrder(metadata: unknown): boolean {
  return (
    typeof metadata === "object" &&
    metadata !== null &&
    (metadata as Record<string, unknown>)["kind"] === COMPETITION_CHECKOUT_KIND
  );
}

function readMetadata(value: unknown): CompetitionCheckoutMetadata | null {
  if (!isCompetitionCheckoutOrder(value)) return null;
  const record = value as Record<string, unknown>;
  const competitionId = record["competitionId"];
  const nickname = record["nickname"];
  if (typeof competitionId !== "string" || typeof nickname !== "string") return null;
  return {
    kind: COMPETITION_CHECKOUT_KIND,
    competitionId,
    competitionTitle:
      typeof record["competitionTitle"] === "string" ? record["competitionTitle"] : "",
    productTitle: typeof record["productTitle"] === "string" ? record["productTitle"] : "",
    productType: "trading_competition",
    nickname,
    quizPassed: record["quizPassed"] === true,
    teamKey: typeof record["teamKey"] === "string" ? record["teamKey"] : null,
    originalAmountCents: Number(record["originalAmountCents"] ?? 0),
    taxAmountCents: Number(record["taxAmountCents"] ?? 0),
    finalAmountCents: Number(record["finalAmountCents"] ?? 0),
    fulfillmentApplied: record["fulfillmentApplied"] === true,
  };
}

/** The wanted nickname, or the first free "Name 2", "Name 3"… if someone took it meanwhile. */
async function freeNickname(tx: TenantTx, competitionId: string, wanted: string): Promise<string> {
  if (!(await repository.nicknameTaken(tx, competitionId, wanted))) return wanted;
  for (let suffix = 2; suffix < 1000; suffix += 1) {
    const tail = ` ${String(suffix)}`;
    const candidate = `${wanted.slice(0, 30 - tail.length)}${tail}`;
    if (!(await repository.nicknameTaken(tx, competitionId, candidate))) return candidate;
  }
  return `${wanted.slice(0, 21)} ${String(Date.now()).slice(-8)}`;
}

async function markForRefund(
  tx: TenantTx,
  ctx: AuditCtx,
  order: PaidOrder,
  competitionId: string,
  reason: string,
): Promise<void> {
  await tx.$executeRawUnsafe(
    `
    update payment_orders
    set metadata_json = coalesce(metadata_json, '{}'::jsonb)
          || jsonb_build_object(
            'refundRequired',
            jsonb_build_object('reason', $2::text, 'detectedAt', now())
          ),
        updated_at = now()
    where id = $1::uuid
    `,
    order.id,
    reason,
  );
  await auditWriter.write(
    tx,
    {
      tenantId: ctx.tenantId,
      actorMembershipId: ctx.actorMembershipId,
      platformPrincipalId: null,
      requestId: ctx.requestId,
    },
    {
      action: "trading_competition.entry_refund_required",
      target: { type: "payment_order", id: order.id },
      before: null,
      after: { refundRequired: true, competitionId },
      reason,
      metadata: {
        amountCents: order.amount_cents,
        currency: order.currency,
        membershipId: order.membership_id,
      },
    },
  );
  structuredLogger.error({
    message: `Paid competition entry needs a refund: ${reason}`,
    module: "payments.fulfilment",
    eventType: "payment.refund_required",
    errorCode: "COMPETITION_ENTRY_REFUND_REQUIRED",
    paymentOrderId: order.id,
    amountCents: order.amount_cents,
    currency: order.currency,
  });
}

/** Marks a competition order paid and creates the learner's entry. Safe to run twice. */
export async function fulfillPaidCompetitionOrder(
  tx: TenantTx,
  ctx: AuditCtx,
  order: PaidOrder,
): Promise<{ enrollmentId: null; created: boolean; paymentOrderId: string }> {
  const metadata = readMetadata(order.metadata_json);
  if (!metadata) {
    throw new AtlasHttpError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: "Payment order is missing competition checkout details.",
    });
  }
  const membershipId = order.membership_id;
  if (!membershipId) {
    throw new AtlasHttpError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: "Payment order has no buyer.",
    });
  }
  const done = { enrollmentId: null, created: false, paymentOrderId: order.id } as const;
  if (order.status === "paid" || metadata.fulfillmentApplied === true) return done;

  const invoiceNumber = order.invoice_number ?? (await allocateInvoiceNumber(tx, order.id));
  const claimed = await tx.$queryRawUnsafe<Array<{ id: string }>>(
    `
    update payment_orders
    set status = 'paid',
        paid_at = coalesce(paid_at, now()),
        invoice_number = coalesce(invoice_number, $2),
        metadata_json = coalesce(metadata_json, '{}'::jsonb) || '{"fulfillmentApplied": true}'::jsonb,
        updated_at = now()
    where id = $1::uuid and status <> 'paid'
    returning id::text
    `,
    order.id,
    invoiceNumber,
  );
  // Only the request that marked it paid makes the entry.
  if (claimed.length === 0) return done;

  const found = await repository.findCompetition(tx, metadata.competitionId, true);
  if (!found || found.status === "draft" || found.status === "cancelled") {
    await markForRefund(
      tx,
      ctx,
      order,
      metadata.competitionId,
      "The competition was cancelled before the payment arrived.",
    );
    return done;
  }
  const row = await withCurrentStatus(tx, found, new Date());
  const status = effectiveStatus(row, new Date());
  if (status === "review" || status === "final") {
    await markForRefund(
      tx,
      ctx,
      order,
      row.id,
      "The competition had ended when the payment arrived.",
    );
    return done;
  }
  if (await repository.findParticipantForMember(tx, row.id, membershipId)) {
    await markForRefund(tx, ctx, order, row.id, "The learner had already joined this competition.");
    return done;
  }
  const settings = rowSettings(row);
  const counts = await repository.counts(tx, row.id);
  if (settings.maxParticipants !== null && counts.participants >= settings.maxParticipants) {
    await markForRefund(
      tx,
      ctx,
      order,
      row.id,
      "The competition filled up before the payment arrived.",
    );
    return done;
  }

  const participant = await createEntry(tx, {
    tenantId: ctx.tenantId,
    row,
    settings,
    membershipId,
    nickname: await freeNickname(tx, row.id, metadata.nickname),
    quizPassed: metadata.quizPassed,
    entrySource: "paid",
    // The chosen team, if it still exists; otherwise the academy places them.
    teamKey:
      settings.teams.enabled && settings.teams.list.some((team) => team.key === metadata.teamKey)
        ? (metadata.teamKey ?? null)
        : null,
  });
  await tx.$executeRawUnsafe(
    `
    update payment_orders
    set metadata_json = metadata_json || jsonb_build_object('participantId', $2::text)
    where id = $1::uuid
    `,
    order.id,
    participant.id,
  );
  await auditWriter.write(
    tx,
    {
      tenantId: ctx.tenantId,
      actorMembershipId: ctx.actorMembershipId,
      platformPrincipalId: null,
      requestId: ctx.requestId,
    },
    {
      action: "trading_competition.entry_paid",
      target: { type: "trading_competition_participant", id: participant.id },
      before: null,
      after: { competitionId: row.id, membershipId, nickname: participant.nickname },
      reason: null,
      metadata: { paymentOrderId: order.id },
    },
  );
  return { enrollmentId: null, created: true, paymentOrderId: order.id };
}

/**
 * When a paid competition is cancelled, every paid entry is marked for a
 * refund (and logged), so nobody is left paying for a competition that won't
 * run. Returns how many orders were marked.
 */
export async function markCancelledCompetitionRefunds(
  tx: TenantTx,
  ctx: AuditCtx,
  competitionId: string,
): Promise<number> {
  const orders = await tx.$queryRawUnsafe<PaidOrder[]>(
    `
    select id::text, membership_id::text, amount_cents, currency, status, metadata_json, invoice_number
    from payment_orders
    where status = 'paid'
      and metadata_json->>'kind' = $1::text
      and metadata_json->>'competitionId' = $2::text
      and metadata_json->'refundRequired' is null
    `,
    COMPETITION_CHECKOUT_KIND,
    competitionId,
  );
  for (const order of orders) {
    await markForRefund(tx, ctx, order, competitionId, "The academy cancelled the competition.");
  }
  return orders.length;
}
