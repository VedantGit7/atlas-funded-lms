import type { z } from "zod";
import { createTenantRoute, noBodySchema } from "@atlas/api";
import { competitionRecordsResponseSchema } from "../../../../../../server/trading-competitions/trading-competitions.schemas";
import { getRecords } from "../../../../../../server/trading-competitions/trading-competitions.learner.service";
import { routeMetadata } from "./route.metadata";

/** The academy's notable records across confirmed competitions. */
export const GET = createTenantRoute<
  Record<string, never>,
  z.output<typeof competitionRecordsResponseSchema>
>({
  metadata: routeMetadata.GET,
  input: noBodySchema,
  output: competitionRecordsResponseSchema,
  handler: async ({ tx, ctx }) => getRecords(tx, ctx),
});
