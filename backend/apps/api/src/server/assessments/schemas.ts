import { z } from "zod";
import { LESSON_TITLE_MAX_LENGTH } from "../lessons/lesson-title.contract";

export const IdSchema = z.uuid();

export const PublishStatusSchema = z.enum(["DRAFT", "REVIEW", "PUBLISHED", "ARCHIVED"]);

export const AssessmentTypeSchema = z.enum([
  "quiz",
  "exam",
  "diagnostic",
  "readiness_review",
  "assignment",
  "section_quiz",
]);

export const ShowAnswersPolicySchema = z.enum([
  "never",
  "after_submit",
  "after_pass",
  "after_graded",
]);

export const AssessmentConfigSchema = z
  .object({
    attemptsAllowed: z.number().int().min(1).max(100).default(1),
    /**
     * Hours a learner waits after finishing an attempt before starting the
     * next one, so a retake follows some study rather than guessing. 0: no wait.
     */
    retakeWaitHours: z.number().int().min(0).max(720).default(0),
    timeLimitSeconds: z.number().int().min(60).max(86400).optional(),
    passMarkPercent: z.number().min(0).max(100).default(70),
    shuffleItems: z.boolean().default(false),
    shuffleOptions: z.boolean().default(false),
    secureMode: z.boolean().default(false),
    proctoringLevel: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]).default(0),
    l1ProctoringEnabled: z.boolean().default(false),
    showAnswersPolicy: ShowAnswersPolicySchema.default("after_submit"),
    /**
     * Ask this many of the quiz's questions, drawn at random when each attempt
     * starts (QA review 2 4.1 "random N from a pool"). Absent: every question.
     */
    questionsPerAttempt: z.number().int().min(1).max(500).optional(),
    /**
     * Negative marking: a wrong answer to an automatically marked question
     * loses this share of the question's marks. Unanswered questions lose
     * nothing, and the total never goes below zero.
     */
    negativeMarkPercent: z.number().min(0).max(100).default(0),
  })
  .strict();

/**
 * Partial config for PUT updates; `timeLimitSeconds: null` clears the limit and
 * `questionsPerAttempt: null` asks every question again.
 */
export const AssessmentConfigPartialSchema = AssessmentConfigSchema.partial().extend({
  timeLimitSeconds: z.number().int().min(60).max(86400).nullable().optional(),
  questionsPerAttempt: z.number().int().min(1).max(500).nullable().optional(),
});

export const AssessmentItemInputSchema = z.object({
  itemId: IdSchema,
  position: z.number().int().min(1).max(1000),
  points: z.coerce.number().min(0).max(10000),
  required: z.boolean().default(true),
});

export const CreateAssessmentBodySchema = z.object({
  title: z.string().trim().min(2).max(180),
  description: z.string().trim().max(2000).optional(),
  assessmentType: AssessmentTypeSchema.default("quiz"),
  config: AssessmentConfigSchema.default({} as z.infer<typeof AssessmentConfigSchema>),
});

export const UpdateAssessmentBodySchema = z.object({
  // A quiz in a course is named after its lesson, so it can be as long.
  title: z.string().trim().min(2).max(LESSON_TITLE_MAX_LENGTH).optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  assessmentType: AssessmentTypeSchema.optional(),
  config: AssessmentConfigPartialSchema.optional(),
  items: z.array(AssessmentItemInputSchema).max(500).optional(),
});

export const ListAssessmentsQuerySchema = z.object({
  type: AssessmentTypeSchema.optional(),
  status: PublishStatusSchema.optional(),
  q: z.string().trim().max(120).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: z.string().optional(),
});

export const GetAssessmentQuerySchema = z.object({
  view: z.enum(["learner"]).optional(),
});

export const AssessmentParamsSchema = z.object({
  id: IdSchema,
});

export const PublishAssessmentBodySchema = z.object({
  reason: z.string().trim().max(500).optional(),
});

export const StartAttemptBodySchema = z
  .object({
    consent: z
      .object({
        consentedAt: z.iso.datetime(),
        level: z.union([z.literal(1), z.literal(2), z.literal(3)]),
      })
      .optional(),
  })
  .strict();

export const SaveAnswerBodySchema = z.object({
  itemId: IdSchema,
  answerJson: z.record(z.string(), z.unknown()),
});

export const SubmitAttemptBodySchema = z.object({}).strict();

export const AttemptParamsSchema = z.object({
  id: IdSchema,
});

export type AssessmentConfig = z.infer<typeof AssessmentConfigSchema>;
export type CreateAssessmentInput = z.infer<typeof CreateAssessmentBodySchema>;
export type UpdateAssessmentInput = z.infer<typeof UpdateAssessmentBodySchema>;
export type ListAssessmentsQuery = z.infer<typeof ListAssessmentsQuerySchema>;
export type AssessmentItemInput = z.infer<typeof AssessmentItemInputSchema>;
export type SaveAnswerInput = z.infer<typeof SaveAnswerBodySchema>;
