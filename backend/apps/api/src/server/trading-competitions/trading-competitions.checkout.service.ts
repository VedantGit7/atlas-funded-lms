import { randomUUID } from "node:crypto";
import { auditWriter } from "@atlas/audit";
import { AtlasHttpError } from "@atlas/core/http/errors";
import type { TenantTx } from "@atlas/db";
import {
  PaymentProviderNotConfiguredError,
  resolvePaymentProvider,
} from "@atlas/domain/payments/payment-provider.registry";
import type { z } from "zod";
import { resolveCheckoutTax } from "../sales-coupons/checkout-pricing";
import { openGatewaySession } from "../sales-coupons/checkout-purchase.service";
import { assertTenantReturnUrl } from "../sales-coupons/checkout-return-url";
import {
  COMPETITION_CHECKOUT_KIND,
  type CompetitionCheckoutMetadata,
} from "./trading-competitions.fulfilment";
import { checkEntry } from "./trading-competitions.learner.service";
import type {
  competitionCheckoutBodySchema,
  competitionCheckoutResponseSchema,
} from "./trading-competitions.schemas";

/**
 * Paying for a paid competition. It goes through the academy's payment
 * gateway like a course: the request records a pending order, the gateway
 * session is opened after it commits, and the paid webhook creates the entry
 * (trading-competitions.fulfilment.ts). The learner's nickname and quiz
 * answers are checked now and travel with the order, so paying is the last
 * step of joining.
 *
 * Coupons, wallet credits and affiliate codes apply to courses only for now.
 */

type LearnerCtx = { tenantId: string; actorMembershipId: string; requestId: string };
type CheckoutResponse = z.output<typeof competitionCheckoutResponseSchema>;

/** Plain data kept by the route's idempotency record between the two halves. */
export type CompetitionCheckoutPlan = {
  paymentOrderId: string;
  gatewayKey: string;
  competitionId: string;
  title: string;
  successUrl: string;
  cancelUrl: string;
  priceCents: number;
  taxCents: number;
  totalCents: number;
  currency: string;
};

/** An open checkout older than this is not reused (Stripe sessions last 24 hours). */
const REUSABLE_CHECKOUT_HOURS = 23;

function refused(message: string): AtlasHttpError {
  return new AtlasHttpError({ code: "VALIDATION_ERROR", status: 400, message });
}

export async function planCompetitionCheckout(
  tx: TenantTx,
  ctx: LearnerCtx,
  competitionId: string,
  input: z.output<typeof competitionCheckoutBodySchema>,
): Promise<CompetitionCheckoutPlan> {
  const successUrl = await assertTenantReturnUrl(tx, input.successUrl, "successUrl");
  const cancelUrl = await assertTenantReturnUrl(tx, input.cancelUrl, "cancelUrl");

  // One checkout at a time per learner and competition (two tabs, retries).
  await tx.$executeRawUnsafe(
    `select pg_advisory_xact_lock(hashtextextended($1::text, 0))`,
    `competition-checkout:${ctx.tenantId}:${ctx.actorMembershipId}:${competitionId}`,
  );

  const { row, settings, quizPassed, teamKey } = await checkEntry(
    tx,
    ctx.actorMembershipId,
    competitionId,
    input,
    true,
  );
  if (settings.priceCents === null || settings.currency === null) {
    throw refused("This competition has no price set. Ask the academy.");
  }
  const priceCents = settings.priceCents;
  const currency = settings.currency;
  const { taxAmountCents, finalAmountCents } = await resolveCheckoutTax(tx, priceCents);

  let gatewayKey: string;
  try {
    gatewayKey = (await resolvePaymentProvider(tx)).gatewayKey;
  } catch (error) {
    if (error instanceof PaymentProviderNotConfiguredError) {
      throw refused(
        "Payments are not set up for this academy yet. Ask an admin to add Stripe or Razorpay.",
      );
    }
    throw error;
  }

  const plan = (paymentOrderId: string): CompetitionCheckoutPlan => ({
    paymentOrderId,
    gatewayKey,
    competitionId: row.id,
    title: settings.title,
    successUrl,
    cancelUrl,
    priceCents,
    taxCents: taxAmountCents,
    totalCents: finalAmountCents,
    currency,
  });

  // The same open order is reused when nothing about it changed.
  const reusable = await tx.$queryRawUnsafe<Array<{ id: string }>>(
    `
    select id::text from payment_orders
    where membership_id = $1::uuid
      and status = 'pending'
      and gateway_key = $2::text
      and amount_cents = $3::int
      and upper(currency) = upper($4::text)
      and metadata_json->>'kind' = $5::text
      and metadata_json->>'competitionId' = $6::text
      and metadata_json->>'nickname' = $7::text
      and metadata_json->>'teamKey' is not distinct from $9::text
      and created_at > now() - make_interval(hours => $8::int)
    order by created_at desc
    limit 1
    `,
    ctx.actorMembershipId,
    gatewayKey,
    finalAmountCents,
    currency,
    COMPETITION_CHECKOUT_KIND,
    row.id,
    input.nickname,
    REUSABLE_CHECKOUT_HOURS,
    teamKey,
  );
  const existing = reusable[0]?.id;
  if (existing) return plan(existing);

  const paymentOrderId = randomUUID();
  const metadata: CompetitionCheckoutMetadata = {
    kind: COMPETITION_CHECKOUT_KIND,
    competitionId: row.id,
    competitionTitle: settings.title,
    productTitle: settings.title,
    productType: "trading_competition",
    nickname: input.nickname,
    quizPassed,
    teamKey,
    originalAmountCents: priceCents,
    taxAmountCents,
    finalAmountCents,
  };
  await tx.$executeRawUnsafe(
    `
    insert into payment_orders (
      id, tenant_id, membership_id, external_id, amount_cents, currency, status,
      metadata_json, gateway_key, product_title, product_type, coupon_amount_cents,
      tax_amount_cents, invoice_number, paid_at, created_at, updated_at
    ) values (
      $1::uuid, app.current_tenant_id(), $2::uuid, $3, $4, $5, 'pending',
      $6::jsonb, $7, $8, 'trading_competition', 0,
      $9, null, null, now(), now()
    )
    `,
    paymentOrderId,
    ctx.actorMembershipId,
    `pending_${paymentOrderId}`,
    finalAmountCents,
    currency,
    JSON.stringify(metadata),
    gatewayKey,
    settings.title,
    taxAmountCents,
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
      action: "checkout.order.created",
      target: { type: "payment_order", id: paymentOrderId },
      before: null,
      after: { competitionId: row.id, amountCents: finalAmountCents, currency, gatewayKey },
      reason: null,
      metadata: { productType: "trading_competition", taxAmountCents },
    },
  );
  return plan(paymentOrderId);
}

/** After the order commits: the gateway session, opened with no pooled connection held. */
export async function completeCompetitionCheckout(
  plan: CompetitionCheckoutPlan,
  ctx: LearnerCtx,
): Promise<CheckoutResponse> {
  const session = await openGatewaySession(
    {
      paymentOrderId: plan.paymentOrderId,
      gatewayKey: plan.gatewayKey,
      amountCents: plan.totalCents,
      currency: plan.currency,
      title: plan.title,
      successUrl: plan.successUrl,
      cancelUrl: plan.cancelUrl,
      metadata: { competitionId: plan.competitionId, membershipId: ctx.actorMembershipId },
    },
    ctx,
  );
  return {
    data: {
      paymentOrderId: plan.paymentOrderId,
      checkoutUrl: session.checkoutUrl,
      clientCheckout: session.clientCheckout ?? null,
      priceCents: plan.priceCents,
      taxCents: plan.taxCents,
      totalCents: plan.totalCents,
      currency: plan.currency,
    },
  };
}
