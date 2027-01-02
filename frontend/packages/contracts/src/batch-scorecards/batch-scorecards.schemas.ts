import { z } from "zod";

/**
 * Class scorecards (competitor plan #20): staff mark each learner in a batch
 * out of 10 on the batch's criteria; reaching the pass mark on average sends
 * batch.scorecard_passed, which automation answers with an offer (#21).
 */

export const scorecardCriterionSchema = z
  .object({
    key: z
      .string()
      .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
      .max(40),
    label: z.string().trim().min(1).max(80),
    /** What a 10 looks like, shown beside the mark. */
    description: z.string().trim().max(300).nullable().default(null),
  })
  .strict();

export const scorecardSettingsSchema = z
  .object({
    criteria: z.array(scorecardCriterionSchema).min(1).max(12),
    /** The average out of 10 a learner needs to pass. */
    passMark: z.number().min(0).max(10).multipleOf(0.5),
  })
  .strict()
  .refine(
    (value) =>
      new Set(value.criteria.map((criterion) => criterion.key)).size === value.criteria.length,
    { message: "Each criterion needs its own name.", path: ["criteria"] },
  );

export const scorecardMarkSchema = z
  .object({
    criterionKey: z.string().max(40),
    /** Out of 10, in half marks; null clears the mark. */
    score: z.number().min(0).max(10).multipleOf(0.5).nullable(),
    note: z.string().trim().max(500).nullable().optional(),
  })
  .strict();

export const saveScorecardMarksBodySchema = z
  .object({
    membershipId: z.uuid(),
    marks: z.array(scorecardMarkSchema).min(1).max(12),
  })
  .strict();

export const scorecardLearnerRowSchema = z.object({
  membershipId: z.uuid(),
  name: z.string(),
  email: z.string().nullable(),
  marks: z.record(z.string(), z.object({ score: z.number(), note: z.string().nullable() })),
  /** Average of the marks given; null until every criterion has a mark. */
  average: z.number().nullable(),
  markedCount: z.number().int().nonnegative(),
  passed: z.boolean(),
  passedAt: z.iso.datetime().nullable(),
});

export const batchScorecardSchema = z.object({
  batchId: z.uuid(),
  batchName: z.string(),
  settings: scorecardSettingsSchema.nullable(),
  learners: z.array(scorecardLearnerRowSchema),
  summary: z.object({
    learners: z.number().int().nonnegative(),
    fullyMarked: z.number().int().nonnegative(),
    passed: z.number().int().nonnegative(),
    classAverage: z.number().nullable(),
    criterionAverages: z.record(z.string(), z.number().nullable()),
  }),
});

export const batchScorecardResponseSchema = z.object({ data: batchScorecardSchema });

export const myScorecardSchema = z.object({
  batchId: z.uuid(),
  batchName: z.string(),
  passMark: z.number(),
  criteria: z.array(
    z.object({
      key: z.string(),
      label: z.string(),
      description: z.string().nullable(),
      score: z.number().nullable(),
      note: z.string().nullable(),
    }),
  ),
  average: z.number().nullable(),
  passed: z.boolean(),
});

export const myScorecardsResponseSchema = z.object({
  data: z.object({ items: z.array(myScorecardSchema) }),
});

export type ScorecardSettings = z.infer<typeof scorecardSettingsSchema>;
export type BatchScorecard = z.infer<typeof batchScorecardSchema>;
export type BatchScorecardResponse = z.infer<typeof batchScorecardResponseSchema>;
export type MyScorecard = z.infer<typeof myScorecardSchema>;
export type MyScorecardsResponse = z.infer<typeof myScorecardsResponseSchema>;
