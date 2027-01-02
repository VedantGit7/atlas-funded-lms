import type { z } from "zod";
import { createTenantRoute, noBodySchema } from "@atlas/api";
import {
  adminCompetitionListResponseSchema,
  adminCompetitionResponseSchema,
  createCompetitionBodySchema,
} from "../../../../server/trading-competitions/trading-competitions.schemas";
import {
  createCompetition,
  listCompetitionsForAdmin,
} from "../../../../server/trading-competitions/trading-competitions.admin.service";
import { routeMetadata } from "./route.metadata";

/** Competitions the academy has set up. */
export const GET = createTenantRoute<
  Record<string, never>,
  z.output<typeof adminCompetitionListResponseSchema>
>({
  metadata: routeMetadata.GET,
  input: noBodySchema,
  output: adminCompetitionListResponseSchema,
  handler: async ({ tx }) => listCompetitionsForAdmin(tx),
});

/** Creates a competition as a draft. */
export const POST = createTenantRoute<
  z.output<typeof createCompetitionBodySchema>,
  z.output<typeof adminCompetitionResponseSchema>
>({
  metadata: routeMetadata.POST,
  body: createCompetitionBodySchema,
  output: adminCompetitionResponseSchema,
  handler: async ({ tx, ctx, input }) => createCompetition(tx, ctx, input.settings),
});
