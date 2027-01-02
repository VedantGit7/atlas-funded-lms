import type { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import {
  orderResultResponseSchema,
  positionParamSchema,
} from "../../../../../../../../../server/trading-competitions/trading-competitions.schemas";
import { closeMyPosition } from "../../../../../../../../../server/trading-competitions/trading-competitions.learner.service";
import { routeMetadata } from "./route.metadata";

/** Closes a trade at the current simulated price. */
export const POST = createTenantRoute<
  Record<string, never>,
  z.output<typeof orderResultResponseSchema>,
  typeof positionParamSchema
>({
  metadata: routeMetadata.POST,
  params: positionParamSchema,
  output: orderResultResponseSchema,
  handler: async ({ tx, ctx, params }) =>
    closeMyPosition(tx, ctx, params["id"], params["positionId"]),
});
