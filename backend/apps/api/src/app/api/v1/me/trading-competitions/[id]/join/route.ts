import type { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import { uuidParamSchema } from "@atlas/membership/schemas/shared";
import {
  accountResponseSchema,
  joinCompetitionBodySchema,
} from "../../../../../../../server/trading-competitions/trading-competitions.schemas";
import { joinCompetition } from "../../../../../../../server/trading-competitions/trading-competitions.learner.service";
import { routeMetadata } from "./route.metadata";

/** Joins with a nickname after accepting the rules. */
export const POST = createTenantRoute<
  z.output<typeof joinCompetitionBodySchema>,
  z.output<typeof accountResponseSchema>,
  typeof uuidParamSchema
>({
  metadata: routeMetadata.POST,
  params: uuidParamSchema,
  body: joinCompetitionBodySchema,
  output: accountResponseSchema,
  handler: async ({ tx, ctx, input, params }) => joinCompetition(tx, ctx, params["id"], input),
});
