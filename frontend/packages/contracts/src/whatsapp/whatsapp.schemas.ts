import { z } from "zod";

export const WA_CAMPAIGN_STATUSES = ["DRAFT", "SCHEDULED", "SENT"] as const;
export const WA_AUDIENCE_TYPES = ["ALL", "GROUP"] as const;
export const WA_TEMPLATE_STATUSES = ["DRAFT", "PENDING", "APPROVED", "REJECTED"] as const;
export const WA_HEADER_TYPES = ["NONE", "TEXT", "IMAGE"] as const;

export const whatsappConnectionDtoSchema = z.object({
  status: z.enum(["DISCONNECTED", "CONNECTED"]),
  providerMode: z.enum(["mock", "meta"]),
  displayName: z.string().nullable(),
  phoneNumber: z.string().nullable(),
  phoneNumberId: z.string().nullable(),
  wabaId: z.string().nullable(),
  accessTokenLast4: z.string().nullable(),
  qualityRating: z.string().nullable(),
  messagingLimit: z.number().int(),
  connectedAt: z.iso.datetime().nullable(),
  hasCredentials: z.boolean(),
  /** The mock provider and "Simulate inbound": development only (QA review 2 H8). */
  devToolsAvailable: z.boolean(),
});

export const whatsappConnectionResponseSchema = z.object({
  data: whatsappConnectionDtoSchema,
});

export const connectWhatsappMockBodySchema = z
  .object({
    displayName: z.string().trim().min(1).max(120),
    phoneNumber: z.string().trim().min(8).max(20),
  })
  .strict();

export const connectWhatsappMetaBodySchema = z
  .object({
    displayName: z.string().trim().min(1).max(120),
    phoneNumber: z.string().trim().min(8).max(20),
    phoneNumberId: z.string().trim().min(1).max(64),
    wabaId: z.string().trim().min(1).max(64),
    accessToken: z.string().trim().min(20).max(2000),
  })
  .strict();

/**
 * Fill-in fields in a template's text (competitor plan #16, #18): Meta's
 * {{1}}, {{2}} ... A notice fills them with its own values, such as the
 * learner's reward code.
 */
export const WHATSAPP_FIELD_PATTERN = /\{\{\s*(\d+)\s*\}\}/g;
export const WHATSAPP_MAX_FIELDS = 10;

/** The field numbers used in a template's text, in order of first use. */
export function whatsappTemplateFieldNumbers(body: string): number[] {
  const seen: number[] = [];
  for (const match of body.matchAll(WHATSAPP_FIELD_PATTERN)) {
    const number = Number(match[1]);
    if (!seen.includes(number)) seen.push(number);
  }
  return seen;
}

/** How many fill-in fields a template has; null when they don't run 1, 2, 3 ... */
export function whatsappTemplateFieldCount(body: string): number | null {
  const numbers = [...whatsappTemplateFieldNumbers(body)].sort((a, b) => a - b);
  return numbers.every((number, index) => number === index + 1) ? numbers.length : null;
}

/** The template's text with its fields filled in (what the learner reads). */
export function fillWhatsappTemplate(body: string, values: readonly string[]): string {
  return body.replace(WHATSAPP_FIELD_PATTERN, (whole, number: string) => {
    const value = values[Number(number) - 1];
    return value === undefined ? whole : value;
  });
}

/** Meta's limit on a template body once its fields are filled in. */
export const WHATSAPP_BODY_MAX_LENGTH = 1024;

/**
 * Field values Meta will take: no line breaks or tabs, no more than four
 * spaces in a row, never empty (a dash instead), and short enough that the
 * filled-in body stays within Meta's length limit. Staff notes can be several
 * lines long, and Meta refuses the whole message over one bad value.
 */
export function whatsappFieldValues(body: string, rawValues: readonly string[]): string[] {
  const fixedLength = body.replace(WHATSAPP_FIELD_PATTERN, "").length;
  const uses = Math.max(1, [...body.matchAll(WHATSAPP_FIELD_PATTERN)].length);
  const budget = Math.max(1, Math.floor((WHATSAPP_BODY_MAX_LENGTH - fixedLength) / uses));
  return rawValues.map((raw) => {
    const value = raw.replace(/\s+/g, " ").trim();
    if (!value) return "-";
    if (value.length <= budget) return value;
    return budget > 1 ? `${value.slice(0, budget - 1).trimEnd()}…` : value.slice(0, budget);
  });
}

export const whatsappTemplateButtonSchema = z.object({
  type: z.enum(["QUICK_REPLY", "URL"]),
  text: z.string().trim().min(1).max(25),
  url: z.url().max(1000).optional(),
});

export const whatsappTemplateDtoSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  category: z.string(),
  language: z.string(),
  headerType: z.enum(WA_HEADER_TYPES),
  headerText: z.string().nullable(),
  headerImageUrl: z.string().nullable(),
  body: z.string(),
  footer: z.string().nullable(),
  buttons: z.array(whatsappTemplateButtonSchema),
  status: z.enum(WA_TEMPLATE_STATUSES),
  metaTemplateId: z.string().nullable(),
  rejectionReason: z.string().nullable(),
  /** An example for each fill-in field, in order ({{1}} first). */
  bodyExamples: z.array(z.string()),
  /** How many fill-in fields the text has; 0 for a fixed message. */
  fieldCount: z.number().int().nonnegative(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const whatsappTemplatesListResponseSchema = z.object({
  data: z.object({ items: z.array(whatsappTemplateDtoSchema) }),
});

export const whatsappTemplateResponseSchema = z.object({ data: whatsappTemplateDtoSchema });

export const createWhatsappTemplateBodySchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1)
      .max(512)
      .regex(/^[a-z0-9_]+$/, "Template name must be lowercase letters, numbers, and underscores."),
    category: z.enum(["MARKETING", "UTILITY", "AUTHENTICATION"]).default("MARKETING"),
    language: z.string().trim().min(2).max(16).default("en"),
    headerType: z.enum(WA_HEADER_TYPES).default("NONE"),
    headerText: z.string().trim().max(60).optional().nullable(),
    headerImageUrl: z.url().max(2000).optional().nullable(),
    body: z.string().trim().min(1).max(1024),
    footer: z.string().trim().max(60).optional().nullable(),
    buttons: z.array(whatsappTemplateButtonSchema).max(3).optional().default([]),
    /** An example for each {{n}} in the text, in order. Meta needs them to review it. */
    bodyExamples: z
      .array(z.string().trim().min(1).max(200))
      .max(WHATSAPP_MAX_FIELDS)
      .optional()
      .default([]),
  })
  .strict()
  .superRefine((body, issue) => {
    const count = whatsappTemplateFieldCount(body.body);
    if (count === null) {
      issue.addIssue({
        code: "custom",
        path: ["body"],
        message: "Number the fill-in fields {{1}}, {{2}}, {{3}} and so on, with none missed.",
      });
      return;
    }
    if (count > WHATSAPP_MAX_FIELDS) {
      issue.addIssue({
        code: "custom",
        path: ["body"],
        message: `Use at most ${String(WHATSAPP_MAX_FIELDS)} fill-in fields.`,
      });
      return;
    }
    if (body.bodyExamples.length !== count) {
      issue.addIssue({
        code: "custom",
        path: ["bodyExamples"],
        message:
          count === 1
            ? "Give an example for the fill-in field."
            : `Give an example for each of the ${String(count)} fill-in fields.`,
      });
    }
  });

export const whatsappCampaignDtoSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  status: z.enum(WA_CAMPAIGN_STATUSES),
  audienceType: z.enum(WA_AUDIENCE_TYPES).nullable(),
  audienceBatchId: z.uuid().nullable(),
  audienceLabel: z.string().nullable(),
  templateId: z.uuid().nullable(),
  templateName: z.string().nullable(),
  templateBody: z.string().nullable(),
  recipientCount: z.number().int().nonnegative(),
  deliveredCount: z.number().int().nonnegative(),
  failedCount: z.number().int().nonnegative(),
  scheduledAt: z.iso.datetime().nullable(),
  sentAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const whatsappCampaignsListQuerySchema = z
  .object({
    status: z
      .enum(["ALL", ...WA_CAMPAIGN_STATUSES])
      .optional()
      .default("ALL"),
    q: z.string().trim().max(200).optional(),
    createdOn: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict();

export const whatsappCampaignsListResponseSchema = z.object({
  data: z.object({ items: z.array(whatsappCampaignDtoSchema) }),
});

export const whatsappCampaignResponseSchema = z.object({ data: whatsappCampaignDtoSchema });

export const createWhatsappCampaignBodySchema = z
  .object({ title: z.string().trim().min(1).max(200) })
  .strict();

export const updateWhatsappCampaignTitleBodySchema = createWhatsappCampaignBodySchema;

export const setWhatsappCampaignAudienceBodySchema = z
  .object({
    audienceType: z.enum(WA_AUDIENCE_TYPES),
    audienceBatchId: z.uuid().optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.audienceType === "GROUP" && !value.audienceBatchId) {
      ctx.addIssue({
        code: "custom",
        message: "audienceBatchId is required when audienceType is GROUP.",
        path: ["audienceBatchId"],
      });
    }
  });

export const selectWhatsappTemplateBodySchema = z.object({ templateId: z.uuid() }).strict();

export const sendWhatsappCampaignBodySchema = z
  .object({
    mode: z.enum(["now", "schedule", "test"]),
    scheduledAt: z.iso.datetime().optional(),
    testPhone: z.string().trim().min(8).max(20).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.mode === "schedule" && !value.scheduledAt) {
      ctx.addIssue({
        code: "custom",
        message: "scheduledAt is required when mode is schedule.",
        path: ["scheduledAt"],
      });
    }
    if (value.mode === "test" && !value.testPhone) {
      ctx.addIssue({
        code: "custom",
        message: "testPhone is required when mode is test.",
        path: ["testPhone"],
      });
    }
  });

export const deleteWhatsappCampaignBodySchema = z
  .object({ titleConfirmation: z.string().trim().min(1).max(200) })
  .strict();

export const deleteWhatsappCampaignResponseSchema = z.object({
  data: z.object({ id: z.uuid(), deleted: z.literal(true) }),
});

export const whatsappRecipientsResponseSchema = z.object({
  data: z.object({
    totalCount: z.number().int().nonnegative(),
    withPhoneCount: z.number().int().nonnegative(),
    items: z.array(
      z.object({
        membershipId: z.uuid(),
        displayName: z.string().nullable(),
        email: z.string().nullable(),
        phone: z.string().nullable(),
      }),
    ),
  }),
});

export const whatsappConversationDtoSchema = z.object({
  id: z.uuid(),
  waPhone: z.string(),
  membershipId: z.uuid().nullable(),
  learnerName: z.string().nullable(),
  lastMessageAt: z.iso.datetime(),
  unreadCount: z.number().int().nonnegative(),
  lastMessagePreview: z.string().nullable(),
});

export const whatsappConversationsListResponseSchema = z.object({
  data: z.object({ items: z.array(whatsappConversationDtoSchema) }),
});

export const whatsappInboxMessageDtoSchema = z.object({
  id: z.uuid(),
  direction: z.enum(["IN", "OUT"]),
  body: z.string(),
  status: z.string(),
  createdAt: z.iso.datetime(),
});

export const whatsappConversationDetailResponseSchema = z.object({
  data: z.object({
    conversation: whatsappConversationDtoSchema,
    messages: z.array(whatsappInboxMessageDtoSchema),
  }),
});

export const replyWhatsappInboxBodySchema = z
  .object({ body: z.string().trim().min(1).max(4096) })
  .strict();

export const simulateWhatsappInboundBodySchema = z
  .object({
    waPhone: z.string().trim().min(8).max(20),
    body: z.string().trim().min(1).max(4096),
    learnerName: z.string().trim().max(120).optional(),
  })
  .strict();
