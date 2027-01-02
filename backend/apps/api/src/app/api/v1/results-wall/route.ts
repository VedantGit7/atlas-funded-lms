import type { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import { reviewResultsReadMetadata } from "../../../../server/results-wall/results-wall.route-metadata";
import {
  staffResultsQuerySchema,
  staffResultsResponseSchema,
} from "../../../../server/results-wall/results-wall.schemas";
import { listResultsForReview } from "../../../../server/results-wall/results-wall.service";

/** Staff: results waiting for review, or already reviewed (competitor plan #17). */
export const GET = createTenantRoute<
  z.output<typeof staffResultsQuerySchema>,
  z.output<typeof staffResultsResponseSchema>
>({
  metadata: reviewResultsReadMetadata,
  input: staffResultsQuerySchema,
  output: staffResultsResponseSchema,
  handler: async ({ tx, ctx, input }) => listResultsForReview(tx, ctx, input),
});
