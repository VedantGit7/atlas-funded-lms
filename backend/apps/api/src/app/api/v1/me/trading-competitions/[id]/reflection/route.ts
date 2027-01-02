import type { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import { uuidParamSchema } from "@atlas/membership/schemas/shared";
import {
  reflectionBodySchema,
  reflectionResponseSchema,
} from "../../../../../../../server/trading-competitions/trading-competitions.schemas";
import { saveMyReflection } from "../../../../../../../server/trading-competitions/trading-competitions.learner.service";
import { routeMetadata } from "./route.metadata";

/** The learner's written reflection on how they traded. */
export const PUT = createTenantRoute<
  z.output<typeof reflectionBodySchema>,
  z.output<typeof reflectionResponseSchema>,
  typeof uuidParamSchema
>({
  metadata: routeMetadata.PUT,
  params: uuidParamSchema,
  body: reflectionBodySchema,
  output: reflectionResponseSchema,
  handler: async ({ tx, ctx, input, params }) => saveMyReflection(tx, ctx, params["id"], input),
});
