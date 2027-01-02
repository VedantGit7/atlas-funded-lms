import { createTenantRoute } from "@atlas/api";
import {
  myScorecardsResponseSchema,
  type MyScorecardsResponse,
} from "../../../../../server/batch-scorecards/batch-scorecards.schemas";
import { listMyScorecards } from "../../../../../server/batch-scorecards/batch-scorecards.service";
import { routeMetadata } from "./route.metadata";

/** The learner's marks in each batch with a scorecard (competitor plan #20). */
export const GET = createTenantRoute<Record<string, never>, MyScorecardsResponse>({
  metadata: routeMetadata,
  output: myScorecardsResponseSchema,
  handler: async ({ tx, ctx }) => listMyScorecards(tx, ctx),
});
