import type { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import { uuidParamSchema } from "@atlas/membership/schemas/shared";
import {
  learnerDrillActionMetadata,
  learnerDrillReadMetadata,
} from "../../../../../../server/drills/drills.route-metadata";
import {
  drillActionBodySchema,
  drillActionResponseSchema,
  learnerDrillResponseSchema,
} from "../../../../../../server/drills/drills.schemas";
import { getLearnerDrill, runDrillAction } from "../../../../../../server/drills/drills.service";

/** The lesson's trading drill and the learner's attempt (competitor plan #13). */
export const GET = createTenantRoute<
  Record<string, never>,
  z.output<typeof learnerDrillResponseSchema>,
  typeof uuidParamSchema
>({
  metadata: learnerDrillReadMetadata,
  params: uuidParamSchema,
  output: learnerDrillResponseSchema,
  handler: async ({ tx, ctx, params }) => getLearnerDrill(tx, ctx, params["id"]),
});

/** Start again, keep the market moving, place an order or close a trade. */
export const POST = createTenantRoute<
  z.output<typeof drillActionBodySchema>,
  z.output<typeof drillActionResponseSchema>,
  typeof uuidParamSchema
>({
  metadata: learnerDrillActionMetadata,
  params: uuidParamSchema,
  body: drillActionBodySchema,
  output: drillActionResponseSchema,
  handler: async ({ tx, ctx, params, input }) => runDrillAction(tx, ctx, params["id"], input),
});
