import { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import { requestSeatMetadata } from "../../../../../../server/batch-seats/batch-seats.route-metadata";
import {
  requestSeatBodySchema,
  seatRequestResponseSchema,
} from "../../../../../../server/batch-seats/batch-seats.schemas";
import {
  requestBatchSeat,
  withdrawBatchSeat,
} from "../../../../../../server/batch-seats/batch-seats.service";

const paramsSchema = z.object({ id: z.uuid() });

/** The learner asks for a seat in the batch (competitor plan #18). */
export const POST = createTenantRoute<
  z.output<typeof requestSeatBodySchema>,
  z.output<typeof seatRequestResponseSchema>,
  typeof paramsSchema
>({
  metadata: requestSeatMetadata,
  params: paramsSchema,
  body: requestSeatBodySchema,
  output: seatRequestResponseSchema,
  handler: async ({ tx, ctx, params, input }) => requestBatchSeat(tx, ctx, params["id"], input),
});

/** The learner takes back their open request. */
export const DELETE = createTenantRoute<
  Record<string, never>,
  z.output<typeof seatRequestResponseSchema>,
  typeof paramsSchema
>({
  metadata: requestSeatMetadata,
  params: paramsSchema,
  output: seatRequestResponseSchema,
  handler: async ({ tx, ctx, params }) => withdrawBatchSeat(tx, ctx, params["id"]),
});
