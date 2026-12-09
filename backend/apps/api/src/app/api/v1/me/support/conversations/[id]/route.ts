import type { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import { uuidParamSchema } from "@atlas/membership/schemas/shared";
import { supportConversationResponseSchema } from "../../../../../../../server/support/support.schemas";
import { getMySupportConversation } from "../../../../../../../server/support/support.service";
import { routeMetadata } from "./route.metadata";

export const GET = createTenantRoute<
  Record<string, never>,
  z.output<typeof supportConversationResponseSchema>,
  typeof uuidParamSchema
>({
  metadata: routeMetadata.GET,
  params: uuidParamSchema,
  output: supportConversationResponseSchema,
  handler: async ({ tx, ctx, params }) => getMySupportConversation(tx, ctx, params["id"]),
});
