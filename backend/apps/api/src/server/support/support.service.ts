import type { TenantTx } from "@atlas/db";
import { conversationNotFound } from "@atlas/domain/messenger/messenger.errors";
import { messengerRepository } from "@atlas/domain/messenger/messenger.repository";
import { notificationRepository } from "../notifications/notification.repository";
import { buildSafeInboxPayload } from "../notifications/notification.service";
import {
  SUPPORT_SOURCE,
  supportRepository,
  type SupportConversationRow,
  type SupportMessageRow,
} from "./support.repository";
import type { ReplySupportConversationBody, StartSupportConversationBody } from "./support.schemas";

type ServiceCtx = { tenantId: string; actorMembershipId: string };

/** Where a learner reads their support conversations. */
export const LEARNER_SUPPORT_PATH = "/support";

const PREVIEW_LENGTH = 140;

function preview(body: string): string {
  const flat = body.replace(/\s+/g, " ").trim();
  return flat.length > PREVIEW_LENGTH ? `${flat.slice(0, PREVIEW_LENGTH - 1)}…` : flat;
}

function toSummary(row: SupportConversationRow, learnerMembershipId: string) {
  return {
    id: row.id,
    subject: row.subject,
    status: row.status,
    messageCount: row.message_count,
    updatedAt: row.updated_at.toISOString(),
    lastMessage:
      row.last_body != null && row.last_sent_at != null
        ? {
            preview: preview(row.last_body),
            fromStaff: row.last_sender !== learnerMembershipId,
            sentAt: row.last_sent_at.toISOString(),
          }
        : null,
  };
}

function toMessage(row: SupportMessageRow, learnerMembershipId: string) {
  return {
    id: row.id,
    body: row.body,
    sentAt: row.sent_at.toISOString(),
    fromYou: row.sender_membership_id === learnerMembershipId,
    senderName: row.sender_name,
  };
}

async function loadThread(tx: TenantTx, ctx: ServiceCtx, conversationId: string) {
  const conversation = await supportRepository.findForLearner(tx, {
    conversationId,
    membershipId: ctx.actorMembershipId,
  });
  if (!conversation) throw conversationNotFound();

  const messages = await supportRepository.listMessages(tx, conversationId);
  const last = messages.at(-1);
  return {
    data: {
      ...toSummary(
        {
          ...conversation,
          last_body: last?.body ?? null,
          last_sender: last?.sender_membership_id ?? null,
          last_sent_at: last?.sent_at ?? null,
        },
        ctx.actorMembershipId,
      ),
      messages: messages.map((row) => toMessage(row, ctx.actorMembershipId)),
    },
  };
}

export async function listMySupportConversations(tx: TenantTx, ctx: ServiceCtx) {
  const rows = await supportRepository.listForLearner(tx, ctx.actorMembershipId);
  return { data: { items: rows.map((row) => toSummary(row, ctx.actorMembershipId)) } };
}

export async function getMySupportConversation(
  tx: TenantTx,
  ctx: ServiceCtx,
  conversationId: string,
) {
  return loadThread(tx, ctx, conversationId);
}

/** A learner writes to the academy; the conversation lands in the staff inbox. */
export async function startSupportConversation(
  tx: TenantTx,
  ctx: ServiceCtx,
  input: StartSupportConversationBody,
) {
  const conversation = await messengerRepository.insertConversation(tx, {
    subject: input.subject,
    metadataJson: { source: SUPPORT_SOURCE, learnerMembershipId: ctx.actorMembershipId },
  });
  await messengerRepository.insertMessage(tx, {
    conversationId: conversation.id,
    senderMembershipId: ctx.actorMembershipId,
    body: input.body,
  });
  return loadThread(tx, ctx, conversation.id);
}

export async function replyToMySupportConversation(
  tx: TenantTx,
  ctx: ServiceCtx,
  conversationId: string,
  input: ReplySupportConversationBody,
) {
  const conversation = await supportRepository.findForLearner(tx, {
    conversationId,
    membershipId: ctx.actorMembershipId,
  });
  if (!conversation) throw conversationNotFound();

  const message = await messengerRepository.insertMessage(tx, {
    conversationId,
    senderMembershipId: ctx.actorMembershipId,
    body: input.body,
  });
  await supportRepository.reopen(tx, conversationId);

  return {
    data: {
      id: message.id,
      body: message.body,
      sentAt: message.sent_at.toISOString(),
      fromYou: true,
      senderName: null,
    },
  };
}

/**
 * When staff answer a learner's support conversation from the Messenger
 * inbox, the learner gets an in-app notice linking to it. Staff-only threads
 * (no learner) and a learner's own messages send nothing.
 */
export async function notifyLearnerOfSupportReply(
  tx: TenantTx,
  ctx: ServiceCtx,
  args: { conversationId: string; messageId: string; senderMembershipId: string },
): Promise<void> {
  const learnerMembershipId = await supportRepository.findLearnerOf(tx, args.conversationId);
  if (!learnerMembershipId || learnerMembershipId === args.senderMembershipId) return;

  const idempotencyKey = `support-reply:${args.messageId}`;
  const existing = await notificationRepository.findDispatchByIdempotencyKey(tx, {
    tenantId: ctx.tenantId,
    idempotencyKey,
  });
  if (existing) return;

  await notificationRepository.insertDispatch(tx, {
    tenantId: ctx.tenantId,
    membershipId: learnerMembershipId,
    channel: "in_app",
    templateKey: "support.replied",
    destination: null,
    idempotencyKey,
    status: "SENT",
    payloadJson: buildSafeInboxPayload({
      title: "Support replied to your message",
      body: "The academy team answered your support message.",
      actionPath: `${LEARNER_SUPPORT_PATH}?conversation=${encodeURIComponent(args.conversationId)}`,
    }),
    sentAt: new Date(),
  });
}
