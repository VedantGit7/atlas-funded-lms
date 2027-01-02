import type { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import { uuidParamSchema } from "@atlas/membership/schemas/shared";
import { myReportResponseSchema } from "../../../../../../../server/trading-competitions/trading-competitions.schemas";
import { getMyReport } from "../../../../../../../server/trading-competitions/trading-competitions.learner.service";
import { routeMetadata } from "./route.metadata";

/** The learner's personal report once the competition has ended. */
export const GET = createTenantRoute<
  Record<string, never>,
  z.output<typeof myReportResponseSchema>,
  typeof uuidParamSchema
>({
  metadata: routeMetadata.GET,
  params: uuidParamSchema,
  output: myReportResponseSchema,
  handler: async ({ tx, ctx, params }) => getMyReport(tx, ctx, params["id"]),
});
