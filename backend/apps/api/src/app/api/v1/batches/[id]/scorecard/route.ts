import { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import {
  getBatchMetadata,
  updateBatchMetadata,
} from "@atlas/domain/batches/batches.route-metadata";
import {
  batchScorecardResponseSchema,
  scorecardSettingsSchema,
} from "../../../../../../server/batch-scorecards/batch-scorecards.schemas";
import {
  getBatchScorecard,
  updateBatchScorecardSettings,
} from "../../../../../../server/batch-scorecards/batch-scorecards.service";

const paramsSchema = z.object({ id: z.uuid() });
const querySchema = z.object({}).strict();
type ScorecardResponse = z.output<typeof batchScorecardResponseSchema>;

/** Staff: the batch's scorecard with every learner's marks (competitor plan #20). */
export const GET = createTenantRoute<
  z.output<typeof querySchema>,
  ScorecardResponse,
  typeof paramsSchema
>({
  metadata: getBatchMetadata,
  params: paramsSchema,
  input: querySchema,
  output: batchScorecardResponseSchema,
  handler: async ({ tx, ctx, params }) => getBatchScorecard(tx, ctx, params["id"]),
});

/** Staff: the scorecard's criteria and pass mark. */
export const PUT = createTenantRoute<
  z.output<typeof scorecardSettingsSchema>,
  ScorecardResponse,
  typeof paramsSchema
>({
  metadata: updateBatchMetadata,
  params: paramsSchema,
  body: scorecardSettingsSchema,
  output: batchScorecardResponseSchema,
  handler: async ({ tx, ctx, params, input }) =>
    updateBatchScorecardSettings(tx, ctx, params["id"], input),
});
