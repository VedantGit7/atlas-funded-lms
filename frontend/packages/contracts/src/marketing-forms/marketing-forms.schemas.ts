import { z } from "zod";

export const formStatusSchema = z.enum(["DRAFT", "LIVE", "UNPUBLISHED"]);
export const formKindSchema = z.enum(["LEAD", "SIGNUP"]);
/**
 * Field types a form can ask for (QA review 2 H30). "password" is gone: a
 * sign-up form starts the academy's real sign-up, where the password is chosen
 * from the emailed link, and a lead form has no use for one.
 */
export const formFieldTypeSchema = z.enum([
  "email",
  "text",
  "textarea",
  "phone",
  "number",
  "date",
  "select",
  "radio",
  "checkboxes",
  "consent",
]);

/** Types whose answers come from the field's options. */
export const FORM_CHOICE_FIELD_TYPES = ["select", "radio", "checkboxes"] as const;

export const formFieldSchema = z
  .object({
    id: z.string().min(1).max(64),
    key: z.string().trim().min(1).max(64),
    label: z.string().trim().min(1).max(200),
    placeholder: z.string().trim().max(200).nullable().optional(),
    fieldType: formFieldTypeSchema,
    /** Choices for dropdown, multiple-choice and checkbox fields. */
    options: z.array(z.string().trim().min(1).max(200)).max(50).optional(),
    /**
     * Choice fields: the tag a contact gets for picking each option, such as
     * "beginner" for "I've never traded" (competitor plan #4).
     */
    optionTags: z.record(z.string().max(200), z.string().trim().min(1).max(40)).optional(),
    /** Choice fields: options that put the contact on the call-back list. */
    followUpOptions: z.array(z.string().trim().min(1).max(200)).max(50).optional(),
    required: z.boolean(),
    isSystem: z.boolean().optional().default(false),
    sortOrder: z.number().int().min(0).max(500),
  })
  .strict();

export const marketingFormDtoSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  description: z.string().nullable(),
  status: formStatusSchema,
  kind: formKindSchema,
  shareToken: z.string(),
  sharePath: z.string(),
  googleSignupEnabled: z.boolean(),
  /** An application form: each entry asks for a seat in this batch (competitor plan #19). */
  batchId: z.uuid().nullable(),
  buttonText: z.string(),
  buttonColor: z.string(),
  buttonTextColor: z.string(),
  thankYouHtml: z.string().nullable(),
  redirectEnabled: z.boolean(),
  redirectUrl: z.string().nullable(),
  fields: z.array(formFieldSchema),
  submissionCount: z.number().int().nonnegative(),
  publishedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const marketingFormsListQuerySchema = z
  .object({
    status: z.enum(["ALL", "DRAFT", "LIVE", "UNPUBLISHED"]).optional().default("ALL"),
    q: z.string().trim().max(200).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict();

export const marketingFormsListResponseSchema = z.object({
  data: z.object({
    items: z.array(marketingFormDtoSchema),
    summary: z.object({
      liveCount: z.number().int().nonnegative(),
      draftCount: z.number().int().nonnegative(),
      unpublishedCount: z.number().int().nonnegative(),
      totalCount: z.number().int().nonnegative(),
    }),
  }),
});

export const marketingFormResponseSchema = z.object({ data: marketingFormDtoSchema });

export const createMarketingFormBodySchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    description: z.string().trim().max(2000).optional().nullable(),
    kind: formKindSchema.optional().default("LEAD"),
  })
  .strict();

export const updateMarketingFormBasicsBodySchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    description: z.string().trim().max(2000).optional().nullable(),
    googleSignupEnabled: z.boolean().optional(),
    /** Link the form to a batch (entries become seat requests), or null to unlink. */
    batchId: z.uuid().nullable().optional(),
  })
  .strict();

export const updateMarketingFormFieldsBodySchema = z
  .object({ fields: z.array(formFieldSchema).max(50) })
  .strict();

export const updateMarketingFormAppearanceBodySchema = z
  .object({
    buttonText: z.string().trim().min(1).max(80),
    buttonColor: z.string().trim().min(3).max(32),
    buttonTextColor: z.string().trim().min(3).max(32),
    thankYouHtml: z.string().trim().max(20000).optional().nullable(),
    redirectEnabled: z.boolean(),
    redirectUrl: z.url().max(2000).optional().nullable(),
  })
  .strict();

export const deleteMarketingFormBodySchema = z
  .object({ titleConfirmation: z.string().trim().min(1).max(200) })
  .strict();

export const deleteMarketingFormResponseSchema = z.object({
  data: z.object({ id: z.uuid(), deleted: z.literal(true) }),
});

export const marketingFormSubmissionDtoSchema = z.object({
  id: z.uuid(),
  formId: z.uuid(),
  contactId: z.uuid(),
  email: z.string(),
  displayName: z.string().nullable(),
  answers: z.record(z.string(), z.unknown()),
  source: z.string(),
  createdAt: z.iso.datetime(),
});

export const marketingFormSubmissionsResponseSchema = z.object({
  data: z.object({ items: z.array(marketingFormSubmissionDtoSchema) }),
});

export const contactFollowUpStatusSchema = z.enum(["open", "done"]);

/** A contact who asked to be called back, until the team marks it done. */
export const contactFollowUpSchema = z.object({
  status: contactFollowUpStatusSchema,
  requestedAt: z.iso.datetime(),
  doneAt: z.iso.datetime().nullable(),
});

export const marketingContactDtoSchema = z.object({
  id: z.uuid(),
  email: z.string(),
  displayName: z.string().nullable(),
  phone: z.string().nullable(),
  sourceFormId: z.uuid().nullable(),
  source: z.string(),
  submissionCount: z.number().int().nonnegative(),
  /** Tags from the answers they gave, across every form they sent. */
  tags: z.array(z.string()),
  followUp: contactFollowUpSchema.nullable(),
  /** Their latest answers, keyed by field key. */
  lastAnswers: z.record(z.string(), z.unknown()),
  associatedForms: z.array(
    z.object({
      id: z.uuid(),
      title: z.string(),
    }),
  ),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const marketingContactsListQuerySchema = z
  .object({
    q: z.string().trim().max(200).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
    tag: z.string().trim().min(1).max(40).optional(),
    /** "open": only contacts waiting for a call back. */
    followUp: z.enum(["open"]).optional(),
  })
  .strict();

export const updateContactFollowUpBodySchema = z
  .object({ status: contactFollowUpStatusSchema })
  .strict();

export const contactFollowUpResponseSchema = z.object({
  data: z.object({ id: z.uuid(), followUp: contactFollowUpSchema.nullable() }),
});

export const marketingContactsListResponseSchema = z.object({
  data: z.object({
    items: z.array(marketingContactDtoSchema),
    summary: z.object({
      totalCount: z.number().int().nonnegative(),
      /** Contacts waiting for a call back, whatever the filter. */
      followUpOpenCount: z.number().int().nonnegative(),
      /** Every tag in use, for the filter. */
      tags: z.array(z.string()),
    }),
  }),
});

export const publicMarketingFormDtoSchema = z.object({
  title: z.string(),
  description: z.string().nullable(),
  kind: formKindSchema,
  googleSignupEnabled: z.boolean(),
  buttonText: z.string(),
  buttonColor: z.string(),
  buttonTextColor: z.string(),
  fields: z.array(
    formFieldSchema.omit({ isSystem: true }).extend({ isSystem: z.boolean().optional() }),
  ),
});

export const publicMarketingFormResponseSchema = z.object({
  data: publicMarketingFormDtoSchema,
});

export const publicSubmitFormBodySchema = z
  .object({
    answers: z.record(
      z.string(),
      z.union([
        z.string().max(10_000),
        z.number(),
        z.boolean(),
        z.null(),
        z.array(z.string().max(200)).max(50),
      ]),
    ),
    source: z.enum(["LINK", "WEBSITE", "CTA"]).optional().default("LINK"),
  })
  .strict();

export const publicSubmitFormResponseSchema = z.object({
  data: z.object({
    submitted: z.literal(true),
    thankYouHtml: z.string().nullable(),
    redirectUrl: z.string().nullable(),
    /** Sign-up forms: the link to finish creating the account was emailed. */
    signupEmailSent: z.boolean(),
  }),
});
