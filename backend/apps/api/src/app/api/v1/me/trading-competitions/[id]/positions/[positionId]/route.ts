import type { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import {
  modifyPositionBodySchema,
  orderResultResponseSchema,
  positionParamSchema,
} from "../../../../../../../../server/trading-competitions/trading-competitions.schemas";
import { modifyMyPosition } from "../../../../../../../../server/trading-competitions/trading-competitions.learner.service";
import { routeMetadata } from "./route.metadata";

/** Moves a trade's stop loss or take profit. */
export const PUT = createTenantRoute<
  z.output<typeof modifyPositionBodySchema>,
  z.output<typeof orderResultResponseSchema>,
  typeof positionParamSchema
>({
  metadata: routeMetadata.PUT,
  params: positionParamSchema,
  body: modifyPositionBodySchema,
  output: orderResultResponseSchema,
  handler: async ({ tx, ctx, input, params }) =>
    modifyMyPosition(tx, ctx, params["id"], params["positionId"], input),
});
