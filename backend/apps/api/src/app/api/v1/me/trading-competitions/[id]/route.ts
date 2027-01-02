import type { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import { uuidParamSchema } from "@atlas/membership/schemas/shared";
import { learnerCompetitionDetailResponseSchema } from "../../../../../../server/trading-competitions/trading-competitions.schemas";
import { getMyCompetition } from "../../../../../../server/trading-competitions/trading-competitions.learner.service";
import { routeMetadata } from "./route.metadata";

/** One competition: rules, awards and whether the learner can join. */
export const GET = createTenantRoute<
  Record<string, never>,
  z.output<typeof learnerCompetitionDetailResponseSchema>,
  typeof uuidParamSchema
>({
  metadata: routeMetadata.GET,
  params: uuidParamSchema,
  output: learnerCompetitionDetailResponseSchema,
  handler: async ({ tx, ctx, params }) => getMyCompetition(tx, ctx, params["id"]),
});
