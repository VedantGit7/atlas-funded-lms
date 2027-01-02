import type { z } from "zod";
import { createTenantRoute, noBodySchema } from "@atlas/api";
import { learnerCompetitionListResponseSchema } from "../../../../../server/trading-competitions/trading-competitions.schemas";
import { listMyCompetitions } from "../../../../../server/trading-competitions/trading-competitions.learner.service";
import { routeMetadata } from "./route.metadata";

/** Competitions the learner can see, with their own entry. */
export const GET = createTenantRoute<
  Record<string, never>,
  z.output<typeof learnerCompetitionListResponseSchema>
>({
  metadata: routeMetadata.GET,
  input: noBodySchema,
  output: learnerCompetitionListResponseSchema,
  handler: async ({ tx, ctx }) => listMyCompetitions(tx, ctx),
});
