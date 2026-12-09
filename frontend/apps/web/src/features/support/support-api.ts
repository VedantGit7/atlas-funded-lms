import type { z } from "zod";
import type {
  supportConversationListResponseSchema,
  supportConversationResponseSchema,
  supportConversationSummarySchema,
  supportMessageResponseSchema,
  supportMessageSchema,
} from "@atlas/contracts/support/support.schemas";
import { clientApi } from "../../lib/client-api";

export type SupportConversationSummary = z.infer<typeof supportConversationSummarySchema>;
export type SupportMessage = z.infer<typeof supportMessageSchema>;
export type SupportThread = z.infer<typeof supportConversationResponseSchema>["data"];

const BASE = "/api/v1/me/support/conversations";

export function listSupportConversations() {
  return clientApi.get<z.infer<typeof supportConversationListResponseSchema>>(BASE);
}

export function getSupportConversation(conversationId: string) {
  return clientApi.get<z.infer<typeof supportConversationResponseSchema>>(
    `/api/v1/me/support/conversations/${encodeURIComponent(conversationId)}`,
  );
}

export function startSupportConversation(body: { subject: string; body: string }) {
  return clientApi.post<z.infer<typeof supportConversationResponseSchema>>(
    BASE,
    body,
    "support-conversation-start",
    { successMessage: "Message sent to support" },
  );
}

export function replyToSupportConversation(conversationId: string, body: string) {
  return clientApi.post<z.infer<typeof supportMessageResponseSchema>>(
    `/api/v1/me/support/conversations/${encodeURIComponent(conversationId)}/messages`,
    { body },
    "support-conversation-reply",
    { successMessage: "Reply sent" },
  );
}
