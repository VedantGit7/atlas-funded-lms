import type { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import { uuidParamSchema } from "@atlas/membership/schemas/shared";
import {
  habitCheckInBodySchema,
  habitResponseSchema,
} from "../../../../../../../server/trading-tools/trading-tools.schemas";
import { setHabitCheckIn } from "../../../../../../../server/trading-tools/trading-tools.service";
import { routeMetadata } from "./route.metadata";

/** Ticks or unticks one day of a habit. */
export const PUT = createTenantRoute<
  z.output<typeof habitCheckInBodySchema>,
  z.output<typeof habitResponseSchema>,
  typeof uuidParamSchema
>({
  metadata: routeMetadata.PUT,
  params: uuidParamSchema,
  body: habitCheckInBodySchema,
  output: habitResponseSchema,
  handler: async ({ tx, ctx, input, params }) => setHabitCheckIn(tx, ctx, params["id"], input),
});
