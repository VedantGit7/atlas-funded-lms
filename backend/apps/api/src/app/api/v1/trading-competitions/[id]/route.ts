import type { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import { uuidParamSchema } from "@atlas/membership/schemas/shared";
import {
  adminCompetitionResponseSchema,
  updateCompetitionBodySchema,
} from "../../../../../server/trading-competitions/trading-competitions.schemas";
import {
  getCompetitionForAdmin,
  updateCompetition,
} from "../../../../../server/trading-competitions/trading-competitions.admin.service";
import { routeMetadata } from "./route.metadata";

/** One competition with every setting (never the market seed). */
export const GET = createTenantRoute<
  Record<string, never>,
  z.output<typeof adminCompetitionResponseSchema>,
  typeof uuidParamSchema
>({
  metadata: routeMetadata.GET,
  params: uuidParamSchema,
  output: adminCompetitionResponseSchema,
  handler: async ({ tx, params }) => getCompetitionForAdmin(tx, params["id"]),
});

/** Saves every setting; once running, only wording, picture and awards change. */
export const PUT = createTenantRoute<
  z.output<typeof updateCompetitionBodySchema>,
  z.output<typeof adminCompetitionResponseSchema>,
  typeof uuidParamSchema
>({
  metadata: routeMetadata.PUT,
  params: uuidParamSchema,
  body: updateCompetitionBodySchema,
  output: adminCompetitionResponseSchema,
  handler: async ({ tx, ctx, input, params }) =>
    updateCompetition(tx, ctx, params["id"], input.settings),
});
