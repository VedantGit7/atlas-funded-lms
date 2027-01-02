import type { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import {
  adminParticipantResponseSchema,
  adminParticipantReviewBodySchema,
  participantParamSchema,
} from "../../../../../../../server/trading-competitions/trading-competitions.schemas";
import { reviewParticipant } from "../../../../../../../server/trading-competitions/trading-competitions.admin.service";
import { routeMetadata } from "./route.metadata";

/** Flags, notes, mentor scores and disqualification. */
export const PUT = createTenantRoute<
  z.output<typeof adminParticipantReviewBodySchema>,
  z.output<typeof adminParticipantResponseSchema>,
  typeof participantParamSchema
>({
  metadata: routeMetadata.PUT,
  params: participantParamSchema,
  body: adminParticipantReviewBodySchema,
  output: adminParticipantResponseSchema,
  handler: async ({ tx, ctx, input, params }) =>
    reviewParticipant(tx, ctx, params["id"], params["participantId"], input),
});
