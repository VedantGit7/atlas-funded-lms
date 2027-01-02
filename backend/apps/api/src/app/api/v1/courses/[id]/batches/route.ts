import { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import { listCourseBatchesMetadata } from "../../../../../../server/batch-seats/batch-seats.route-metadata";
import { courseBatchesResponseSchema } from "../../../../../../server/batch-seats/batch-seats.schemas";
import { listCourseBatches } from "../../../../../../server/batch-seats/batch-seats.service";

const paramsSchema = z.object({ id: z.uuid() });
const querySchema = z.object({}).strict();

/** The course's open batches, seats left, and where the learner stands (competitor plan #18). */
export const GET = createTenantRoute<
  z.output<typeof querySchema>,
  z.output<typeof courseBatchesResponseSchema>,
  typeof paramsSchema
>({
  metadata: listCourseBatchesMetadata,
  params: paramsSchema,
  input: querySchema,
  output: courseBatchesResponseSchema,
  handler: async ({ tx, ctx, params }) => listCourseBatches(tx, ctx, params["id"]),
});
