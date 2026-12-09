import type { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import {
  startSupportConversationBodySchema,
  supportConversationListResponseSchema,
  supportConversationResponseSchema,
} from "../../../../../../server/support/support.schemas";
import {
  listMySupportConversations,
  startSupportConversation,
} from "../../../../../../server/support/support.service";
import { routeMetadata } from "./route.metadata";

export const GET = createTenantRoute<
  Record<string, never>,
  z.output<typeof supportConversationListResponseSchema>
>({
  metadata: routeMetadata.GET,
  output: supportConversationListResponseSchema,
  handler: async ({ tx, ctx }) => listMySupportConversations(tx, ctx),
});

export const POST = createTenantRoute<
  z.output<typeof startSupportConversationBodySchema>,
  z.output<typeof supportConversationResponseSchema>
>({
  metadata: routeMetadata.POST,
  body: startSupportConversationBodySchema,
  output: supportConversationResponseSchema,
  handler: async ({ tx, ctx, input }) => startSupportConversation(tx, ctx, input),
});
