import { z } from "zod";
import { lessonPlayerContentSchema, videoProviderSchema } from "./lesson-schemas";

/**
 * A free preview lesson as a visitor sees it (the academy ticked "Free
 * preview" in Studio). Nothing about any learner: no progress, no attempts.
 */
export const publicLessonParamsSchema = z.object({ id: z.uuid(), lessonId: z.uuid() }).strict();

export const publicPreviewLessonSchema = z.object({
  id: z.uuid(),
  courseId: z.uuid(),
  courseTitle: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  lessonType: z.string().nullable(),
  /**
   * What the lesson shows. Null for a live class or an assignment, which are
   * for enrolled learners; a quiz comes without its questions or attempts.
   */
  content: lessonPlayerContentSchema.nullable(),
  videoProvider: videoProviderSchema.nullable(),
  videoUrl: z.string().nullable(),
  durationSeconds: z.number().int().nullable(),
  /** The previous and next free preview lessons in the course, if any. */
  previousPreviewLessonId: z.uuid().nullable(),
  nextPreviewLessonId: z.uuid().nullable(),
  /** How many lessons the course has in all, for "1 of 24 lessons is free". */
  totalLessons: z.number().int().nonnegative(),
});

export const publicPreviewLessonResponseSchema = z.object({
  data: publicPreviewLessonSchema,
});

export type PublicPreviewLesson = z.infer<typeof publicPreviewLessonSchema>;
export type PublicPreviewLessonResponse = z.infer<typeof publicPreviewLessonResponseSchema>;
