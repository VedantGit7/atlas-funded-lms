import type { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import {
  participantParamSchema,
  traderStatsResponseSchema,
} from "../../../../../../../../server/trading-competitions/trading-competitions.schemas";
import { getTraderStats } from "../../../../../../../../server/trading-competitions/trading-competitions.learner.service";
import { routeMetadata } from "./route.metadata";

/** One trader's figures, opened from their leaderboard row. */
export const GET = createTenantRoute<
  Record<string, never>,
  z.output<typeof traderStatsResponseSchema>,
  typeof participantParamSchema
>({
  metadata: routeMetadata.GET,
  params: participantParamSchema,
  output: traderStatsResponseSchema,
  handler: async ({ tx, ctx, params }) =>
    getTraderStats(tx, ctx, params["id"], params["participantId"]),
});
