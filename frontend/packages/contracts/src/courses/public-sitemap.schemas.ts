import { z } from "zod";

/**
 * What an academy's sitemap may list: only pages a visitor can open without
 * signing in. Nothing about any learner is included.
 */
export const publicSitemapCourseSchema = z.object({
  id: z.uuid(),
  updatedAt: z.iso.datetime(),
});

export const publicSitemapLessonSchema = z.object({
  courseId: z.uuid(),
  lessonId: z.uuid(),
  updatedAt: z.iso.datetime(),
});

export const publicSitemapResponseSchema = z.object({
  data: z.object({
    courses: z.array(publicSitemapCourseSchema),
    /** Lessons the academy marked as a free preview, in courses that are public. */
    previewLessons: z.array(publicSitemapLessonSchema),
    diagnosticAvailable: z.boolean(),
    /** Published extra pages at `/p/{slug}` (Admin › Branding › Landing pages). */
    landingPages: z.array(z.object({ slug: z.string() })),
    /** Published glossary terms at `/glossary/{slug}`. */
    glossaryTerms: z.array(z.object({ slug: z.string(), updatedAt: z.iso.datetime() })),
    /** True when the results wall at `/results` has at least one approved result. */
    resultsWallAvailable: z.boolean().default(false),
  }),
});

export type PublicSitemapResponse = z.infer<typeof publicSitemapResponseSchema>;
