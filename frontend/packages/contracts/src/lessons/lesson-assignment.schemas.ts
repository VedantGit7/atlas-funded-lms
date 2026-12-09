import { z } from "zod";

/**
 * A course's assignment lesson (QA S1.12, review 1 C25, review 2 H16, owner
 * decision D10): instructions on the lesson, one piece of work handed in as
 * text or a file, marked by an instructor against a rubric or model answer.
 *
 * Behind it is the lesson's own assessment with one hand-marked question, so
 * submitting, the grading queue, feedback and the "marked" notice are the
 * same as for a quiz's written answers. One submission; the lesson completes
 * once it's marked.
 */

/** The longest instructions, rubric or model answer an author can write. */
export const ASSIGNMENT_TEXT_MAX = 20000;
/** The guidance limit the question bank allows (item-definition.contract.ts). */
export const ASSIGNMENT_GUIDANCE_MAX = 10000;
export const ASSIGNMENT_MAX_MARKS = 1000;

export const assignmentSubmissionTypeSchema = z.enum(["text", "file"]);

export const putLessonAssignmentBodySchema = z
  .object({
    instructions: z.string().max(ASSIGNMENT_TEXT_MAX),
    /** How learners hand in their work. */
    submissionType: assignmentSubmissionTypeSchema,
    maxMarks: z.coerce.number().int().min(1).max(ASSIGNMENT_MAX_MARKS),
    /** Null: no due date. */
    dueAt: z.iso.datetime({ offset: true }).nullable(),
    /** What graders mark against; learners don't see it. */
    rubric: z.string().max(ASSIGNMENT_GUIDANCE_MAX),
    modelAnswer: z.string().max(ASSIGNMENT_GUIDANCE_MAX),
  })
  .strict();

export const lessonAssignmentSchema = z.object({
  lessonId: z.uuid(),
  lessonTitle: z.string(),
  courseId: z.uuid(),
  /** The course can be edited now (it's a draft or live, not in review). */
  editable: z.boolean(),
  /** The lesson, its section and the course are live, so learners see it. */
  lessonLive: z.boolean(),
  instructions: z.string(),
  dueAt: z.string().nullable(),
  /** Null until the first save. */
  setup: z
    .object({
      assessmentId: z.uuid(),
      submissionType: assignmentSubmissionTypeSchema,
      maxMarks: z.number(),
      rubric: z.string(),
      modelAnswer: z.string(),
      /** Learners have handed in work, so the submission type is fixed. */
      submissionCount: z.number().int(),
    })
    .nullable(),
});

export const lessonAssignmentResponseSchema = z.object({ data: lessonAssignmentSchema });

export type AssignmentSubmissionType = z.infer<typeof assignmentSubmissionTypeSchema>;
export type PutLessonAssignmentBody = z.infer<typeof putLessonAssignmentBodySchema>;
export type LessonAssignment = z.infer<typeof lessonAssignmentSchema>;
export type LessonAssignmentResponse = z.infer<typeof lessonAssignmentResponseSchema>;
