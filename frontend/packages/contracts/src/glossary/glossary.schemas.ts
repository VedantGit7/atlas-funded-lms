import { z } from "zod";

/**
 * An academy's glossary (competitor plan #3): an A to Z list of terms with a
 * public page each, a short definition that lessons show when a learner points
 * at a linked word, and related terms.
 */

export const GLOSSARY_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const glossaryStatusSchema = z.enum(["DRAFT", "PUBLISHED"]);

const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1)
  .max(80)
  .regex(GLOSSARY_SLUG_PATTERN, "Use lowercase letters, numbers and hyphens, such as stop-loss");

const listOf = (max: number, itemMax: number) =>
  z
    .array(z.string().trim().min(1).max(itemMax))
    .max(max)
    .transform((items) => [...new Set(items)]);

const optionalText = (max: number) =>
  z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? null : value),
    z.string().trim().max(max).nullable(),
  );

export const glossaryTermSchema = z.object({
  id: z.uuid(),
  slug: z.string(),
  term: z.string(),
  shortDefinition: z.string(),
  body: z.string().nullable(),
  category: z.string().nullable(),
  aliases: z.array(z.string()),
  relatedSlugs: z.array(z.string()),
  status: glossaryStatusSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const glossaryTermBodySchema = z
  .object({
    term: z.string().trim().min(1, "Add the term").max(120),
    /** Made from the term when left out. */
    slug: slugSchema.optional(),
    shortDefinition: z.string().trim().min(1, "Add a short definition").max(300),
    body: optionalText(10000).default(null),
    category: optionalText(60).default(null),
    aliases: listOf(20, 120).default([]),
    relatedSlugs: z.array(slugSchema).max(20).default([]),
    status: glossaryStatusSchema.default("DRAFT"),
  })
  .strict();

export const glossaryListQuerySchema = z
  .object({
    q: z.string().trim().max(120).optional(),
    status: glossaryStatusSchema.optional(),
  })
  .strict();

export const glossaryTermResponseSchema = z.object({ data: glossaryTermSchema });
export const glossaryListResponseSchema = z.object({
  data: z.object({ items: z.array(glossaryTermSchema) }),
});
export const glossaryDeleteResponseSchema = z.object({
  data: z.object({ id: z.uuid(), deleted: z.literal(true) }),
});

/** What visitors and learners see: published terms only, no status or dates. */
export const publicGlossaryTermSchema = z.object({
  slug: z.string(),
  term: z.string(),
  shortDefinition: z.string(),
  category: z.string().nullable(),
  aliases: z.array(z.string()),
});

export const publicGlossaryListResponseSchema = z.object({
  data: z.object({
    items: z.array(publicGlossaryTermSchema),
    /** One term chosen for today, the same for everyone all day. */
    termOfTheDay: publicGlossaryTermSchema.nullable(),
  }),
});

export const publicGlossaryTermDetailSchema = publicGlossaryTermSchema.extend({
  body: z.string().nullable(),
  updatedAt: z.iso.datetime(),
  related: z.array(publicGlossaryTermSchema),
  /** The terms either side in A to Z order, for browsing. */
  previous: z.object({ slug: z.string(), term: z.string() }).nullable(),
  next: z.object({ slug: z.string(), term: z.string() }).nullable(),
});

export const publicGlossaryTermResponseSchema = z.object({
  data: publicGlossaryTermDetailSchema,
});

export const publicGlossarySlugParamsSchema = z.object({ slug: slugSchema });

export type GlossaryTerm = z.infer<typeof glossaryTermSchema>;
export type GlossaryTermBody = z.infer<typeof glossaryTermBodySchema>;
export type PublicGlossaryTerm = z.infer<typeof publicGlossaryTermSchema>;
export type PublicGlossaryListResponse = z.infer<typeof publicGlossaryListResponseSchema>;
export type PublicGlossaryTermResponse = z.infer<typeof publicGlossaryTermResponseSchema>;
