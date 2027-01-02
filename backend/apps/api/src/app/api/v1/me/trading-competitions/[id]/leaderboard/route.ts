import type { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import { uuidParamSchema } from "@atlas/membership/schemas/shared";
import { leaderboardResponseSchema } from "../../../../../../../server/trading-competitions/trading-competitions.schemas";
import { getLeaderboard } from "../../../../../../../server/trading-competitions/trading-competitions.learner.service";
import { routeMetadata } from "./route.metadata";

/** The leaderboard, refreshed at the academy's chosen interval. */
export const GET = createTenantRoute<
  Record<string, never>,
  z.output<typeof leaderboardResponseSchema>,
  typeof uuidParamSchema
>({
  metadata: routeMetadata.GET,
  params: uuidParamSchema,
  output: leaderboardResponseSchema,
  handler: async ({ tx, ctx, params }) => getLeaderboard(tx, ctx, params["id"]),
});
