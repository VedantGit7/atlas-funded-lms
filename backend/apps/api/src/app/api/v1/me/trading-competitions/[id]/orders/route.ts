import type { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import { uuidParamSchema } from "@atlas/membership/schemas/shared";
import {
  orderResultResponseSchema,
  placeOrderBodySchema,
} from "../../../../../../../server/trading-competitions/trading-competitions.schemas";
import { placeMyOrder } from "../../../../../../../server/trading-competitions/trading-competitions.learner.service";
import { routeMetadata } from "./route.metadata";

/** Opens a trade at the current simulated price. */
export const POST = createTenantRoute<
  z.output<typeof placeOrderBodySchema>,
  z.output<typeof orderResultResponseSchema>,
  typeof uuidParamSchema
>({
  metadata: routeMetadata.POST,
  params: uuidParamSchema,
  body: placeOrderBodySchema,
  output: orderResultResponseSchema,
  handler: async ({ tx, ctx, input, params }) => placeMyOrder(tx, ctx, params["id"], input),
});
