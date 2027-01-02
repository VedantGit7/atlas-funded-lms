import type { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import { uuidParamSchema } from "@atlas/membership/schemas/shared";
import {
  competitionCheckoutBodySchema,
  competitionCheckoutResponseSchema,
} from "../../../../../../../server/trading-competitions/trading-competitions.schemas";
import {
  completeCompetitionCheckout,
  planCompetitionCheckout,
  type CompetitionCheckoutPlan,
} from "../../../../../../../server/trading-competitions/trading-competitions.checkout.service";
import { routeMetadata } from "./route.metadata";

/**
 * Pays for a paid competition: records the order in the request transaction,
 * then opens the gateway session after it commits, so no pooled connection is
 * held across the Stripe or Razorpay call. The entry is made when the paid
 * webhook arrives.
 */
export const POST = createTenantRoute<
  z.output<typeof competitionCheckoutBodySchema>,
  CompetitionCheckoutPlan,
  typeof uuidParamSchema
>({
  metadata: routeMetadata.POST,
  params: uuidParamSchema,
  body: competitionCheckoutBodySchema,
  output: competitionCheckoutResponseSchema,
  handler: async ({ tx, ctx, input, params }) =>
    planCompetitionCheckout(tx, ctx, params["id"], input),
  // Replays rerun this; it returns the session already recorded on the order.
  afterCommitIsIdempotent: true,
  afterCommit: async ({ result, ctx }) => completeCompetitionCheckout(result, ctx),
});
