import { z } from "zod";

/** Saved lessons (competitor plan #9): a learner keeps a lesson to come back to. */

export const saveBookmarkBodySchema = z
  .object({ note: z.string().trim().max(500).nullable().optional() })
  .strict();

export const lessonBookmarkStateSchema = z.object({
  lessonId: z.uuid(),
  saved: z.boolean(),
  note: z.string().nullable(),
});

export const lessonBookmarkResponseSchema = z.object({ data: lessonBookmarkStateSchema });

export const myBookmarkSchema = z.object({
  id: z.uuid(),
  lessonId: z.uuid(),
  lessonTitle: z.string(),
  courseId: z.uuid(),
  courseTitle: z.string(),
  moduleTitle: z.string(),
  note: z.string().nullable(),
  savedAt: z.iso.datetime(),
});

export const myBookmarksQuerySchema = z
  .object({ q: z.string().trim().max(120).optional() })
  .strict();

export const myBookmarksResponseSchema = z.object({
  data: z.object({ items: z.array(myBookmarkSchema) }),
});

/** Saved glossary terms: a learner keeps a term to read again. */
export const glossaryBookmarkParamsSchema = z.object({
  slug: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
});

export const glossaryBookmarkStateSchema = z.object({
  slug: z.string(),
  saved: z.boolean(),
});

export const glossaryBookmarkResponseSchema = z.object({ data: glossaryBookmarkStateSchema });

export const mySavedTermSchema = z.object({
  id: z.uuid(),
  slug: z.string(),
  term: z.string(),
  shortDefinition: z.string(),
  category: z.string().nullable(),
  savedAt: z.iso.datetime(),
});

export const mySavedTermsResponseSchema = z.object({
  data: z.object({ items: z.array(mySavedTermSchema) }),
});

export type LessonBookmarkState = z.infer<typeof lessonBookmarkStateSchema>;
export type MyBookmark = z.infer<typeof myBookmarkSchema>;
export type MyBookmarksResponse = z.infer<typeof myBookmarksResponseSchema>;
export type GlossaryBookmarkState = z.infer<typeof glossaryBookmarkStateSchema>;
export type GlossaryBookmarkResponse = z.infer<typeof glossaryBookmarkResponseSchema>;
export type MySavedTerm = z.infer<typeof mySavedTermSchema>;
export type MySavedTermsResponse = z.infer<typeof mySavedTermsResponseSchema>;
