import type { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import {
  tradeJournalEntryBodySchema,
  tradeJournalEntryResponseSchema,
  tradeJournalListQuerySchema,
  tradeJournalListResponseSchema,
} from "../../../../../server/trading-tools/trading-tools.schemas";
import {
  addTradeJournalEntry,
  listTradeJournal,
} from "../../../../../server/trading-tools/trading-tools.service";
import { routeMetadata } from "./route.metadata";

/** The learner's own trade journal (QA review 1 D4). */
export const GET = createTenantRoute<
  z.output<typeof tradeJournalListQuerySchema>,
  z.output<typeof tradeJournalListResponseSchema>
>({
  metadata: routeMetadata.GET,
  input: tradeJournalListQuerySchema,
  output: tradeJournalListResponseSchema,
  handler: async ({ tx, ctx, input }) => listTradeJournal(tx, ctx, input),
});

export const POST = createTenantRoute<
  z.output<typeof tradeJournalEntryBodySchema>,
  z.output<typeof tradeJournalEntryResponseSchema>
>({
  metadata: routeMetadata.POST,
  body: tradeJournalEntryBodySchema,
  output: tradeJournalEntryResponseSchema,
  handler: async ({ tx, ctx, input }) => addTradeJournalEntry(tx, ctx, input),
});
