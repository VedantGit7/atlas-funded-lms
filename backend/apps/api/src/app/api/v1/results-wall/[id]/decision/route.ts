import { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import { reviewResultsWriteMetadata } from "../../../../../../server/results-wall/results-wall.route-metadata";
import {
  decideResultBodySchema,
  staffResultResponseSchema,
} from "../../../../../../server/results-wall/results-wall.schemas";
import { decideResult } from "../../../../../../server/results-wall/results-wall.service";

const paramsSchema = z.object({ id: z.uuid() });

/** Staff approve, decline, or take down a result; the learner is told. */
export const POST = createTenantRoute<
  z.output<typeof decideResultBodySchema>,
  z.output<typeof staffResultResponseSchema>,
  typeof paramsSchema
>({
  metadata: reviewResultsWriteMetadata,
  params: paramsSchema,
  body: decideResultBodySchema,
  output: staffResultResponseSchema,
  handler: async ({ tx, ctx, params, input }) => decideResult(tx, ctx, params["id"], input),
});
