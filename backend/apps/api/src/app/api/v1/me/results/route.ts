import type { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import {
  readMyResultsMetadata,
  writeMyResultsMetadata,
} from "../../../../../server/results-wall/results-wall.route-metadata";
import {
  createResultBodySchema,
  myResultResponseSchema,
  myResultsResponseSchema,
} from "../../../../../server/results-wall/results-wall.schemas";
import {
  createMyResult,
  listMyResults,
} from "../../../../../server/results-wall/results-wall.service";

/** The learner's own results for the results wall (competitor plan #17). */
export const GET = createTenantRoute<
  Record<string, never>,
  z.output<typeof myResultsResponseSchema>
>({
  metadata: readMyResultsMetadata,
  output: myResultsResponseSchema,
  handler: async ({ tx, ctx }) => listMyResults(tx, ctx),
});

/** Shares a result, with an optional proof screenshot, for staff to review. */
export const POST = createTenantRoute<
  z.output<typeof createResultBodySchema>,
  z.output<typeof myResultResponseSchema>
>({
  metadata: writeMyResultsMetadata,
  body: createResultBodySchema,
  output: myResultResponseSchema,
  handler: async ({ tx, ctx, input }) => createMyResult(tx, ctx, input),
});
