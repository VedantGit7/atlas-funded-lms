import { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import { writeMyResultsMetadata } from "../../../../../../server/results-wall/results-wall.route-metadata";
import {
  myResultResponseSchema,
  updateMyResultBodySchema,
} from "../../../../../../server/results-wall/results-wall.schemas";
import {
  updateMyResult,
  withdrawMyResult,
} from "../../../../../../server/results-wall/results-wall.service";

const paramsSchema = z.object({ id: z.uuid() });
type MyResultResponse = z.output<typeof myResultResponseSchema>;

/** Changes how the learner's name shows on the wall. */
export const PATCH = createTenantRoute<
  z.output<typeof updateMyResultBodySchema>,
  MyResultResponse,
  typeof paramsSchema
>({
  metadata: writeMyResultsMetadata,
  params: paramsSchema,
  body: updateMyResultBodySchema,
  output: myResultResponseSchema,
  handler: async ({ tx, ctx, params, input }) => updateMyResult(tx, ctx, params["id"], input),
});

/** Takes the result down, or back before review. */
export const DELETE = createTenantRoute<
  Record<string, never>,
  MyResultResponse,
  typeof paramsSchema
>({
  metadata: writeMyResultsMetadata,
  params: paramsSchema,
  output: myResultResponseSchema,
  handler: async ({ tx, ctx, params }) => withdrawMyResult(tx, ctx, params["id"]),
});
