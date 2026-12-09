import type { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import { uuidParamSchema } from "@atlas/membership/schemas/shared";
import {
  replySupportConversationBodySchema,
  supportMessageResponseSchema,
} from "../../../../../../../../server/support/support.schemas";
import { replyToMySupportConversation } from "../../../../../../../../server/support/support.service";
import { routeMetadata } from "./route.metadata";

export const POST = createTenantRoute<
  z.output<typeof replySupportConversationBodySchema>,
  z.output<typeof supportMessageResponseSchema>,
  typeof uuidParamSchema
>({
  metadata: routeMetadata.POST,
  params: uuidParamSchema,
  body: replySupportConversationBodySchema,
  output: supportMessageResponseSchema,
  handler: async ({ tx, ctx, params, input }) =>
    replyToMySupportConversation(tx, ctx, params["id"], input),
});
