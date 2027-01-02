import type { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import { uuidParamSchema } from "@atlas/membership/schemas/shared";
import { accountResponseSchema } from "../../../../../../../server/trading-competitions/trading-competitions.schemas";
import { getMyAccount } from "../../../../../../../server/trading-competitions/trading-competitions.learner.service";
import { routeMetadata } from "./route.metadata";

/** The learner's account brought up to this moment, with the price chart. */
export const GET = createTenantRoute<
  Record<string, never>,
  z.output<typeof accountResponseSchema>,
  typeof uuidParamSchema
>({
  metadata: routeMetadata.GET,
  params: uuidParamSchema,
  output: accountResponseSchema,
  handler: async ({ tx, ctx, params }) => getMyAccount(tx, ctx, params["id"]),
});
