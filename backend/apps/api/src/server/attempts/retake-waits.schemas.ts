import { z } from "zod";

/**
 * Quizzes and tests the learner must wait before trying again (competitor
 * plan #12): the learner home counts each one down.
 */
export const myRetakeWaitSchema = z.object({
  assessmentId: z.uuid(),
  title: z.string(),
  /** When the next attempt opens. */
  nextAttemptAt: z.iso.datetime(),
  attemptsRemaining: z.number().int().nonnegative(),
  /** The course lesson the quiz sits in; null for a test on its own. */
  lesson: z.object({ courseId: z.uuid(), lessonId: z.uuid(), courseTitle: z.string() }).nullable(),
});

export const myRetakeWaitsResponseSchema = z.object({
  data: z.object({ items: z.array(myRetakeWaitSchema) }),
});

export type MyRetakeWait = z.infer<typeof myRetakeWaitSchema>;
export type MyRetakeWaitsResponse = z.infer<typeof myRetakeWaitsResponseSchema>;
