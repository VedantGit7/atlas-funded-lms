import type { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import { uuidParamSchema } from "@atlas/membership/schemas/shared";
import {
  competitionStatusResponseSchema,
  competitionStatusActionBodySchema,
} from "../../../../../../server/trading-competitions/trading-competitions.schemas";
import { changeCompetitionStatus } from "../../../../../../server/trading-competitions/trading-competitions.admin.service";
import { routeMetadata } from "./route.metadata";

/** Publish, unpublish, cancel, recompute or confirm the results. */
export const POST = createTenantRoute<
  z.output<typeof competitionStatusActionBodySchema>,
  z.output<typeof competitionStatusResponseSchema>,
  typeof uuidParamSchema
>({
  metadata: routeMetadata.POST,
  params: uuidParamSchema,
  body: competitionStatusActionBodySchema,
  output: competitionStatusResponseSchema,
  handler: async ({ tx, ctx, input, params }) =>
    changeCompetitionStatus(tx, ctx, params["id"], input),
});
