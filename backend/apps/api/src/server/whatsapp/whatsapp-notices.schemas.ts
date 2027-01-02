import { z } from "zod";
import { LEARNER_EMAIL_NOTIFICATION_KEYS } from "../notifications/notification.events";

/**
 * Learner notices by WhatsApp (competitor plan #16, #18): a learner agrees to
 * get them on a number, and the academy picks, for each notice, an approved
 * template and which of the notice's values fills each {{1}}, {{2}} ...
 */

export const WHATSAPP_NOTICE_KEYS = LEARNER_EMAIL_NOTIFICATION_KEYS;
export const whatsappNoticeKeySchema = z.enum(WHATSAPP_NOTICE_KEYS);
export type WhatsappNoticeKey = z.infer<typeof whatsappNoticeKeySchema>;

/** Values every notice has, on top of its own. */
export const WHATSAPP_COMMON_NOTICE_FIELDS = [
  { key: "learnerName", sample: "Priya", description: "The learner's first name." },
  { key: "academyName", sample: "Your academy", description: "Your academy's name." },
] as const;

/** The words a learner agrees to; kept with their opt-in. */
export const WHATSAPP_OPT_IN_CONSENT_TEXT =
  "I agree to get messages about my learning from this academy on WhatsApp, such as seat decisions and reward codes. I can stop them at any time here.";

// ---- learner opt-in -------------------------------------------------------

/** A phone number with its country code. Spaces, dashes and brackets are allowed. */
export const whatsappPhoneSchema = z
  .string()
  .trim()
  .max(24)
  .transform((value) =>
    value
      .replace(/[\s\-().]/g, "")
      .replace(/^\+/, "")
      .replace(/^00/, ""),
  )
  .pipe(
    z
      .string()
      .regex(
        /^[1-9][0-9]{7,14}$/,
        "Enter your number with its country code, for example +91 98765 43210.",
      ),
  );

export const whatsappOptInDtoSchema = z.object({
  optedIn: z.boolean(),
  /** Digits with the country code, as stored. Null when never given. */
  phone: z.string().nullable(),
  optedInAt: z.iso.datetime().nullable(),
  optedOutAt: z.iso.datetime().nullable(),
  /** Whether the academy sends any notice by WhatsApp; if not, the switch is hidden. */
  available: z.boolean(),
  consentText: z.string(),
});
export type WhatsappOptInDto = z.infer<typeof whatsappOptInDtoSchema>;

export const whatsappOptInResponseSchema = z.object({ data: whatsappOptInDtoSchema });

export const updateWhatsappOptInBodySchema = z.discriminatedUnion("optedIn", [
  z
    .object({
      optedIn: z.literal(true),
      phone: whatsappPhoneSchema,
      /** The learner ticked the agreement; the server stores its own copy of the words. */
      agreed: z.literal(true, { error: "Tick the box to agree to WhatsApp messages." }),
    })
    .strict(),
  z.object({ optedIn: z.literal(false) }).strict(),
]);
export type UpdateWhatsappOptInBody = z.infer<typeof updateWhatsappOptInBodySchema>;

// ---- admin notice settings ------------------------------------------------

export const whatsappNoticeFieldSchema = z.object({
  key: z.string(),
  sample: z.string(),
  description: z.string(),
});

export const whatsappNoticeSettingDtoSchema = z.object({
  key: whatsappNoticeKeySchema,
  name: z.string(),
  description: z.string(),
  /** The values this notice can put into a template. */
  fields: z.array(whatsappNoticeFieldSchema),
  enabled: z.boolean(),
  templateId: z.uuid().nullable(),
  /** The field for {{1}}, {{2}} ... in order. */
  fieldKeys: z.array(z.string()),
  /** What a learner would read, filled with the sample values; null without a template. */
  preview: z.string().nullable(),
  /** Why it can't send yet, in plain words; null when it's ready. */
  problem: z.string().nullable(),
  updatedAt: z.iso.datetime().nullable(),
});
export type WhatsappNoticeSettingDto = z.infer<typeof whatsappNoticeSettingDtoSchema>;

export const whatsappNoticeTemplateOptionSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  language: z.string(),
  status: z.string(),
  body: z.string(),
  fieldCount: z.number().int().nonnegative(),
});

export const whatsappNoticeSettingsResponseSchema = z.object({
  data: z.object({
    connected: z.boolean(),
    /** Learners who agreed to WhatsApp notices and gave a number. */
    optedInCount: z.number().int().nonnegative(),
    notices: z.array(whatsappNoticeSettingDtoSchema),
    /** Approved templates a notice can use. */
    templates: z.array(whatsappNoticeTemplateOptionSchema),
  }),
});
export type WhatsappNoticeSettingsResponse = z.infer<typeof whatsappNoticeSettingsResponseSchema>;

export const whatsappNoticeKeyParamsSchema = z.object({ key: whatsappNoticeKeySchema }).strict();

export const updateWhatsappNoticeSettingBodySchema = z
  .object({
    enabled: z.boolean(),
    templateId: z.uuid().nullable(),
    fieldKeys: z.array(z.string().trim().min(1).max(60)).max(10),
  })
  .strict();
export type UpdateWhatsappNoticeSettingBody = z.infer<typeof updateWhatsappNoticeSettingBodySchema>;

export const whatsappNoticeSettingResponseSchema = z.object({
  data: whatsappNoticeSettingDtoSchema,
});
