import { withTenantTx } from "@atlas/db";
import {
  OutboxDeliveryError,
  type OutboxHandler,
} from "@atlas/events/services/outbox-worker.service";
import { getWhatsappProvider } from "./whatsapp.provider";
import { whatsappRepository } from "./whatsapp.repository";
import { resolveCredentials } from "./whatsapp.service";
import {
  WHATSAPP_NOTICE_DESTINATION,
  WHATSAPP_NOTICE_MAX_AGE_MS,
  WHATSAPP_NOTICE_REQUESTED_EVENT,
  whatsappNoticePayloadSchema,
} from "./whatsapp-notices.events";

/**
 * Sends one learner notice by WhatsApp (competitor plan #16, #18), then keeps
 * a copy in the academy's WhatsApp inbox. Before sending it checks again that
 * WhatsApp is still connected and the learner has not stopped the messages
 * or changed their number since the notice was queued.
 */
export const handleWhatsappNoticeOutboxEvent: OutboxHandler["handle"] = async (event) => {
  if (event.eventType !== WHATSAPP_NOTICE_REQUESTED_EVENT) return;
  const tenantId = event.tenantId;
  if (!tenantId) throw new OutboxDeliveryError("permanent", "WHATSAPP_NOTICE_TENANT_REQUIRED");
  const payload = whatsappNoticePayloadSchema.parse(event.payload);

  // A seat decision a day late is worse than none: drop it.
  if (Date.now() - Date.parse(payload.requestedAt) > WHATSAPP_NOTICE_MAX_AGE_MS) return;

  const ready = await withTenantTx(
    { tenantId, requestId: event.requestId, allowAnonymousTenantRead: true },
    async (tx) => {
      const connection = await whatsappRepository.getConnection(tx);
      if (connection?.status !== "CONNECTED") return null;
      const optIn = await tx.$queryRaw<Array<{ phone: string }>>`
        select phone from whatsapp_opt_ins
        where membership_id = ${payload.membershipId}::uuid and status = 'OPTED_IN'
        limit 1
      `;
      if (optIn[0]?.phone !== payload.phone) return null;
      return { connection, credentials: resolveCredentials(connection) };
    },
  );
  // Disconnected, or the learner stopped the messages: nothing to send.
  if (!ready) return;

  const provider = getWhatsappProvider(ready.connection.provider_mode === "meta" ? "meta" : "mock");
  let metaMessageId: string;
  try {
    const sent = await provider.sendTemplate(ready.credentials, {
      toPhone: payload.phone,
      templateName: payload.templateName,
      language: payload.language,
      body: payload.text,
      bodyParams: payload.params,
      requestId: event.requestId,
    });
    metaMessageId = sent.metaMessageId;
  } catch {
    // Meta may have taken it; a retry could send it twice.
    throw new OutboxDeliveryError("reconciliation_required", "WHATSAPP_NOTICE_ACCEPTANCE_UNKNOWN");
  }

  await withTenantTx(
    { tenantId, requestId: event.requestId, allowAnonymousTenantRead: true },
    async (tx) => {
      const conversationId = await whatsappRepository.upsertConversation(tx, {
        waPhone: `+${payload.phone}`,
        membershipId: payload.membershipId,
        learnerName: payload.learnerName,
        incrementUnread: false,
      });
      await whatsappRepository.insertInboxMessage(tx, {
        conversationId,
        direction: "OUT",
        body: payload.text,
        status: "SENT",
        metaMessageId,
      });
    },
  );
};

export const whatsappNoticeOutboxHandlers: OutboxHandler[] = [
  {
    destinationKey: WHATSAPP_NOTICE_DESTINATION,
    // At most once: a crash mid-send must not message the learner twice.
    retryOnCrash: false,
    handle: handleWhatsappNoticeOutboxEvent,
  },
];
