import { z } from "zod";
import { pageInfoSchema } from "@atlas/membership/schemas/shared";
import { courseInstructorSchema, courseLevelSchema } from "./schemas";
import { learnerOutlineModuleSchema } from "./course-outline.schemas";

/**
 * The public course catalogue (QA review 1 M3, decision D7): published courses
 * and their outlines for visitors who are not signed in. Nothing about any
 * learner is included: no enrolment, progress or lesson content.
 */
export const publicCourseListQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(50).default(24),
    cursor: z.string().max(500).optional(),
    q: z.string().trim().min(1).max(200).optional(),
    sort: z.enum(["updated_desc", "title_asc", "title_desc"]).default("updated_desc"),
  })
  .strict();

const publicCoursePricingFields = {
  accessTier: z.enum(["FREE", "PAID"]),
  priceCents: z.number().int().nonnegative().nullable(),
  currency: z.string().length(3).nullable(),
  compareAtPriceCents: z.number().int().nonnegative().nullable(),
};

export const publicCourseListItemSchema = z.object({
  id: z.uuid(),
  slug: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  coverKey: z.string().nullable(),
  ...publicCoursePricingFields,
  level: courseLevelSchema.nullable(),
  category: z.string().nullable(),
  durationSeconds: z.number().int().nonnegative().nullable(),
  lessonCount: z.number().int().nonnegative(),
  studentCount: z.number().int().nonnegative(),
  instructor: courseInstructorSchema.nullable(),
  ratingAverage: z.number().min(0).max(5).nullable(),
  ratingCount: z.number().int().nonnegative(),
});

export const publicCourseListResponseSchema = z.object({
  data: z.object({
    items: z.array(publicCourseListItemSchema),
    pageInfo: pageInfoSchema,
  }),
});

export const publicCourseOutlineLessonSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  position: z.number().int(),
  durationSeconds: z.number().int().nullable(),
  lessonType: z.string().nullable(),
  /** A free preview lesson: visitors can read it at /courses/{id}/lessons/{lessonId}. */
  isPreview: z.boolean(),
});

export const publicCourseOutlineModuleSchema = learnerOutlineModuleSchema
  .omit({ lessons: true })
  .extend({ lessons: z.array(publicCourseOutlineLessonSchema) });

export const publicCourseDetailSchema = z.object({
  id: z.uuid(),
  slug: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  shortDescription: z.string().nullable(),
  coverKey: z.string().nullable(),
  ...publicCoursePricingFields,
  level: courseLevelSchema.nullable(),
  category: z.string().nullable(),
  instructors: z.array(z.object({ name: z.string(), avatarUrl: z.string().nullable() })),
  outcomes: z.array(z.string()),
  faqs: z.array(z.object({ question: z.string(), answer: z.string() })),
  promoVideoUrl: z.string().nullable(),
  studentCount: z.number().int().nonnegative(),
  totalLessons: z.number().int().nonnegative(),
  modules: z.array(publicCourseOutlineModuleSchema),
  updatedAt: z.iso.datetime(),
});

export const publicCourseDetailResponseSchema = z.object({
  data: publicCourseDetailSchema,
});

export const publicCourseIdParamsSchema = z.object({ id: z.uuid() }).strict();

export type PublicCourseListQuery = z.output<typeof publicCourseListQuerySchema>;
export type PublicCourseListResponse = z.infer<typeof publicCourseListResponseSchema>;
export type PublicCourseDetail = z.infer<typeof publicCourseDetailSchema>;
export type PublicCourseDetailResponse = z.infer<typeof publicCourseDetailResponseSchema>;
