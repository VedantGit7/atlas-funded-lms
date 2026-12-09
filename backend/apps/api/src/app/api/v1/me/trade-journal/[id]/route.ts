import type { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import { uuidParamSchema } from "@atlas/membership/schemas/shared";
import {
  deletedResponseSchema,
  tradeJournalEntryBodySchema,
  tradeJournalEntryResponseSchema,
} from "../../../../../../server/trading-tools/trading-tools.schemas";
import {
  deleteTradeJournalEntry,
  updateTradeJournalEntry,
} from "../../../../../../server/trading-tools/trading-tools.service";
import { routeMetadata } from "./route.metadata";

/** One trade in the learner's own journal: saved whole, or deleted. */
export const PUT = createTenantRoute<
  z.output<typeof tradeJournalEntryBodySchema>,
  z.output<typeof tradeJournalEntryResponseSchema>,
  typeof uuidParamSchema
>({
  metadata: routeMetadata.PUT,
  params: uuidParamSchema,
  body: tradeJournalEntryBodySchema,
  output: tradeJournalEntryResponseSchema,
  handler: async ({ tx, ctx, input, params }) =>
    updateTradeJournalEntry(tx, ctx, params["id"], input),
});

export const DELETE = createTenantRoute<
  Record<string, never>,
  z.output<typeof deletedResponseSchema>,
  typeof uuidParamSchema
>({
  metadata: routeMetadata.DELETE,
  params: uuidParamSchema,
  output: deletedResponseSchema,
  handler: async ({ tx, ctx, params }) => deleteTradeJournalEntry(tx, ctx, params["id"]),
});
