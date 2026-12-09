import type { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import {
  listMessagesQuerySchema,
  messageListResponseSchema,
  messageResponseSchema,
  sendMessageBodySchema,
} from "@atlas/domain/messenger/messenger.dto";
import {
  listMessagesMetadata,
  sendMessageMetadata,
} from "@atlas/domain/messenger/messenger.route-metadata";
import { listMessages, sendMessage } from "@atlas/domain/messenger/messenger.service";
import { notifyLearnerOfSupportReply } from "../../../../../../../server/support/support.service";
import { z as zod } from "zod";

const paramsSchema = zod.object({ id: zod.uuid() });

export const GET = createTenantRoute<
  z.output<typeof listMessagesQuerySchema>,
  z.output<typeof messageListResponseSchema>,
  typeof paramsSchema
>({
  metadata: listMessagesMetadata,
  params: paramsSchema,
  input: listMessagesQuerySchema,
  output: messageListResponseSchema,
  handler: async ({ tx, ctx, params, input }) => listMessages(tx, ctx, params["id"], input),
});

export const POST = createTenantRoute<
  z.output<typeof sendMessageBodySchema>,
  z.output<typeof messageResponseSchema>,
  typeof paramsSchema
>({
  metadata: sendMessageMetadata,
  params: paramsSchema,
  body: sendMessageBodySchema,
  output: messageResponseSchema,
  handler: async ({ tx, ctx, params, input }) => {
    const sent = await sendMessage(tx, ctx, params["id"], input);
    // A staff reply to a learner's support message tells the learner (QA R2 H27).
    await notifyLearnerOfSupportReply(tx, ctx, {
      conversationId: sent.data.conversationId,
      messageId: sent.data.id,
      senderMembershipId: sent.data.senderMembershipId,
    });
    return sent;
  },
});
