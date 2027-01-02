import { z } from "zod";

/**
 * One learner notice to send by WhatsApp (competitor plan #16, #18). Raised
 * only by `queueWhatsappNotices`, so this event type has no history: turning
 * on the sender never sends old notices.
 */
export const WHATSAPP_NOTICE_REQUESTED_EVENT = "whatsapp.notice_requested";
export const WHATSAPP_NOTICE_DESTINATION = "whatsapp.notice.send";

/** A notice older than this is dropped, not sent late. */
export const WHATSAPP_NOTICE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export const whatsappNoticePayloadSchema = z
  .object({
    noticeKey: z.string().min(1).max(80),
    membershipId: z.uuid(),
    phone: z.string().regex(/^[0-9]{8,15}$/),
    learnerName: z.string().nullable(),
    templateId: z.uuid(),
    templateName: z.string().min(1).max(512),
    language: z.string().min(2).max(16),
    params: z.array(z.string().max(1024)).max(10),
    /** The message as the learner reads it, kept in the WhatsApp inbox. */
    text: z.string().min(1).max(4096),
    requestedAt: z.iso.datetime(),
  })
  .strict();
export type WhatsappNoticePayload = z.infer<typeof whatsappNoticePayloadSchema>;
