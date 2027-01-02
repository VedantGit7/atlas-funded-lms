import { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import { listSeatRequestsMetadata } from "../../../../../../server/batch-seats/batch-seats.route-metadata";
import {
  batchSeatRequestsQuerySchema,
  batchSeatRequestsResponseSchema,
} from "../../../../../../server/batch-seats/batch-seats.schemas";
import { listBatchSeatRequests } from "../../../../../../server/batch-seats/batch-seats.service";

const paramsSchema = z.object({ id: z.uuid() });

/** Staff: the batch's seat requests, the waitlist first (competitor plan #18). */
export const GET = createTenantRoute<
  z.output<typeof batchSeatRequestsQuerySchema>,
  z.output<typeof batchSeatRequestsResponseSchema>,
  typeof paramsSchema
>({
  metadata: listSeatRequestsMetadata,
  params: paramsSchema,
  input: batchSeatRequestsQuerySchema,
  output: batchSeatRequestsResponseSchema,
  handler: async ({ tx, ctx, params, input }) =>
    listBatchSeatRequests(tx, ctx, params["id"], input),
});
