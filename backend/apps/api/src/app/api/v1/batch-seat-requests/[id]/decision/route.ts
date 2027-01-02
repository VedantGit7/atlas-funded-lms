import { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import { decideSeatRequestMetadata } from "../../../../../../server/batch-seats/batch-seats.route-metadata";
import {
  decideSeatRequestBodySchema,
  seatRequestResponseSchema,
} from "../../../../../../server/batch-seats/batch-seats.schemas";
import { decideBatchSeatRequest } from "../../../../../../server/batch-seats/batch-seats.service";

const paramsSchema = z.object({ id: z.uuid() });

/** Staff approve or decline a seat request; the learner is told (competitor plan #18). */
export const POST = createTenantRoute<
  z.output<typeof decideSeatRequestBodySchema>,
  z.output<typeof seatRequestResponseSchema>,
  typeof paramsSchema
>({
  metadata: decideSeatRequestMetadata,
  params: paramsSchema,
  body: decideSeatRequestBodySchema,
  output: seatRequestResponseSchema,
  handler: async ({ tx, ctx, params, input }) =>
    decideBatchSeatRequest(tx, ctx, params["id"], input),
});
