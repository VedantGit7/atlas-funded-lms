import type { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import {
  habitBodySchema,
  habitListResponseSchema,
  habitResponseSchema,
} from "../../../../../server/trading-tools/trading-tools.schemas";
import { addHabit, listHabits } from "../../../../../server/trading-tools/trading-tools.service";
import { routeMetadata } from "./route.metadata";

/** The habits the learner tracks (QA review 1 D4). */
export const GET = createTenantRoute<
  Record<string, never>,
  z.output<typeof habitListResponseSchema>
>({
  metadata: routeMetadata.GET,
  output: habitListResponseSchema,
  handler: async ({ tx, ctx }) => listHabits(tx, ctx),
});

export const POST = createTenantRoute<
  z.output<typeof habitBodySchema>,
  z.output<typeof habitResponseSchema>
>({
  metadata: routeMetadata.POST,
  body: habitBodySchema,
  output: habitResponseSchema,
  handler: async ({ tx, ctx, input }) => addHabit(tx, ctx, input),
});
