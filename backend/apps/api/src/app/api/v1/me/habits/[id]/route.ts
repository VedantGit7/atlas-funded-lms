import type { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import { uuidParamSchema } from "@atlas/membership/schemas/shared";
import {
  deletedResponseSchema,
  habitBodySchema,
  habitResponseSchema,
} from "../../../../../../server/trading-tools/trading-tools.schemas";
import {
  deleteHabit,
  renameHabit,
} from "../../../../../../server/trading-tools/trading-tools.service";
import { routeMetadata } from "./route.metadata";

/** One of the learner's habits: renamed, or removed with its history. */
export const PATCH = createTenantRoute<
  z.output<typeof habitBodySchema>,
  z.output<typeof habitResponseSchema>,
  typeof uuidParamSchema
>({
  metadata: routeMetadata.PATCH,
  params: uuidParamSchema,
  body: habitBodySchema,
  output: habitResponseSchema,
  handler: async ({ tx, ctx, input, params }) => renameHabit(tx, ctx, params["id"], input),
});

export const DELETE = createTenantRoute<
  Record<string, never>,
  z.output<typeof deletedResponseSchema>,
  typeof uuidParamSchema
>({
  metadata: routeMetadata.DELETE,
  params: uuidParamSchema,
  output: deletedResponseSchema,
  handler: async ({ tx, ctx, params }) => deleteHabit(tx, ctx, params["id"]),
});
