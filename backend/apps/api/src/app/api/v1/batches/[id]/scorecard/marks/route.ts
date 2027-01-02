import { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import { updateBatchMetadata } from "@atlas/domain/batches/batches.route-metadata";
import {
  batchScorecardResponseSchema,
  saveScorecardMarksBodySchema,
} from "../../../../../../../server/batch-scorecards/batch-scorecards.schemas";
import { saveBatchScorecardMarks } from "../../../../../../../server/batch-scorecards/batch-scorecards.service";

const paramsSchema = z.object({ id: z.uuid() });

/** Staff: one learner's marks out of 10 (competitor plan #20). */
export const PUT = createTenantRoute<
  z.output<typeof saveScorecardMarksBodySchema>,
  z.output<typeof batchScorecardResponseSchema>,
  typeof paramsSchema
>({
  metadata: updateBatchMetadata,
  params: paramsSchema,
  body: saveScorecardMarksBodySchema,
  output: batchScorecardResponseSchema,
  handler: async ({ tx, ctx, params, input }) =>
    saveBatchScorecardMarks(tx, ctx, params["id"], input),
});
