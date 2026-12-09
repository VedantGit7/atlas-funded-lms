import { z } from "zod";

/**
 * Learner support (QA R2 H27): a learner writes to the academy from inside
 * the app, and staff answer from the Messenger inbox. A learner only ever
 * sees their own conversations.
 */

const rejectClientTenantFields = z
  .object({
    tenant_id: z.never().optional(),
    tenantId: z.never().optional(),
    membership_id: z.never().optional(),
    membershipId: z.never().optional(),
  })
  .loose();

const messageBody = z.string().trim().min(1, "Write a message.").max(5000);

export const startSupportConversationBodySchema = rejectClientTenantFields
  .extend({
    subject: z.string().trim().min(1, "Add a subject.").max(200),
    body: messageBody,
  })
  .strict();

export const replySupportConversationBodySchema = rejectClientTenantFields
  .extend({ body: messageBody })
  .strict();

export const supportConversationSummarySchema = z.object({
  id: z.uuid(),
  subject: z.string().nullable(),
  status: z.string(),
  messageCount: z.number().int(),
  updatedAt: z.iso.datetime(),
  lastMessage: z
    .object({
      preview: z.string(),
      fromStaff: z.boolean(),
      sentAt: z.iso.datetime(),
    })
    .nullable(),
});

export const supportMessageSchema = z.object({
  id: z.uuid(),
  body: z.string(),
  sentAt: z.iso.datetime(),
  /** True for the learner's own messages, false for staff replies. */
  fromYou: z.boolean(),
  senderName: z.string().nullable(),
});

export const supportConversationListResponseSchema = z.object({
  data: z.object({ items: z.array(supportConversationSummarySchema) }),
});

export const supportConversationResponseSchema = z.object({
  data: supportConversationSummarySchema.extend({
    messages: z.array(supportMessageSchema),
  }),
});

export const supportMessageResponseSchema = z.object({ data: supportMessageSchema });

export type StartSupportConversationBody = z.output<typeof startSupportConversationBodySchema>;
export type ReplySupportConversationBody = z.output<typeof replySupportConversationBodySchema>;
