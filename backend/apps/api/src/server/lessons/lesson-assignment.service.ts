import type { TenantTx } from "@atlas/db";
import { auditWriter } from "@atlas/audit";
import { AtlasHttpError } from "@atlas/core/http/errors";
import { assessmentsRepository, type AssessmentRow } from "../assessments/assessments.repository";
import { canEditCourseContent } from "../courses/course-state-guards";
import {
  decodeExplanationJson,
  itemRegistryRepository,
} from "../item-registry/item-registry.repository";
import { itemRegistryService, resolveItemDefinition } from "../item-registry/item-registry.service";
import type {
  AssignmentSubmissionType,
  LessonAssignment,
  PutLessonAssignmentBody,
} from "./lesson-assignment.schemas";
import { unwrapArticleBody } from "./lesson-player-content";
import { saveLessonAssessment } from "./lesson-quiz.service";
import type { LessonQuizSettings } from "./lesson-quiz.schemas";
import { lessonNotFound } from "./lessons.errors";
import {
  findLessonWithModuleAndCourse,
  resolveLessonType,
  type LessonRow,
} from "./lessons.repository";
import { quizAssessmentIdOf } from "./quiz-lessons";

/**
 * Assignment lessons (QA S1.12, review 1 C25, review 2 H16; decision D10).
 *
 * The lesson keeps the instructions (its body) and the due date; its
 * assessment holds one hand-marked question: a written answer or a file. The
 * question's marks are the assignment's marks and its answer key carries the
 * rubric and model answer graders see. One submission, pass mark 0, so the
 * lesson completes when an instructor has marked it (quiz-lessons.ts).
 *
 * Who may: whoever may edit the course, while it's a draft or live, as for
 * quiz lessons. The question is edited here rather than through the question
 * bank, whose edits are limited to the question's author.
 */

type ServiceCtx = {
  tenantId: string;
  actorMembershipId: string;
  requestId: string;
};

/** One submission, marked by hand; answers show once marked. */
export const ASSIGNMENT_SETTINGS: LessonQuizSettings = {
  attemptsAllowed: 1,
  retakeWaitHours: 0,
  timeLimitSeconds: null,
  passMarkPercent: 0,
  shuffleItems: false,
  shuffleOptions: false,
  showAnswersPolicy: "after_graded",
  questionsPerAttempt: null,
  negativeMarkPercent: 0,
};

const ITEM_TYPE: Record<AssignmentSubmissionType, string> = {
  text: "long_answer",
  file: "file_upload",
};

function submissionTypeOf(itemTypeKey: string): AssignmentSubmissionType | null {
  if (itemTypeKey === "long_answer") return "text";
  if (itemTypeKey === "file_upload") return "file";
  return null;
}

function notAnAssignmentLesson(): AtlasHttpError {
  return new AtlasHttpError({
    code: "VALIDATION_ERROR",
    status: 409,
    message: "This lesson isn't an assignment lesson.",
  });
}

function courseLocked(): AtlasHttpError {
  return new AtlasHttpError({
    code: "VALIDATION_ERROR",
    status: 409,
    message: "This course is in review or archived. Edit its assignment after the review.",
  });
}

function submissionTypeFixed(): AtlasHttpError {
  return new AtlasHttpError({
    code: "VALIDATION_ERROR",
    status: 409,
    message:
      "Learners have already handed in work, so the way they hand it in can't change now. Keep the current type, or make a new assignment lesson.",
  });
}

async function requireAssignmentLesson(
  tx: TenantTx,
  ctx: ServiceCtx,
  lessonId: string,
): Promise<LessonRow> {
  const lesson = await findLessonWithModuleAndCourse({ tx, lessonId });
  if (!lesson || lesson.tenantId !== ctx.tenantId) throw lessonNotFound();
  const type = resolveLessonType({
    contentJson: lesson.contentJson,
    videoUrl: lesson.videoUrl,
    videoProvider: lesson.videoProvider,
  });
  if (type !== "assignment") throw notAnAssignmentLesson();
  return lesson;
}

function lessonIsLive(lesson: LessonRow): boolean {
  return (
    lesson.status === "PUBLISHED" &&
    lesson.moduleStatus === "PUBLISHED" &&
    lesson.courseStatus === "PUBLISHED"
  );
}

/** The assignment's settings kept on the lesson (content_json.assignment). */
function storedAssignment(lesson: LessonRow): { dueAt: string | null } {
  const raw = lesson.contentJson?.["assignment"];
  const record =
    raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const dueAt = record["dueAt"];
  return { dueAt: typeof dueAt === "string" && dueAt ? dueAt : null };
}

async function findAssessment(
  tx: TenantTx,
  ctx: ServiceCtx,
  lesson: LessonRow,
): Promise<AssessmentRow | null> {
  const assessmentId = quizAssessmentIdOf(lesson);
  if (!assessmentId) return null;
  const assessment = await assessmentsRepository.findById(tx, assessmentId);
  return assessment && assessment.tenant_id === ctx.tenantId ? assessment : null;
}

/** The assignment's one question, with its marks. */
async function findQuestion(tx: TenantTx, assessment: AssessmentRow | null) {
  if (!assessment) return null;
  const [row] = await assessmentsRepository.listAssessmentItems(tx, assessment.id);
  if (!row) return null;
  const item = await itemRegistryRepository.findItemById(tx, row.item_id);
  return item ? { item, points: Number(row.points) } : null;
}

/** Work learners have handed in or started (not abandoned or voided). */
async function countSubmissions(tx: TenantTx, assessmentId: string): Promise<number> {
  return tx.attempt.count({
    where: { assessment_id: assessmentId, status: { notIn: ["ABANDONED", "VOIDED"] } },
  });
}

function guidanceOf(explanationJson: unknown): { rubric: string; modelAnswer: string } {
  const key = decodeExplanationJson(explanationJson).answerKeyJson;
  const record =
    key && typeof key === "object" && !Array.isArray(key) ? (key as Record<string, unknown>) : {};
  return {
    rubric: typeof record["rubric"] === "string" ? record["rubric"] : "",
    modelAnswer: typeof record["modelAnswer"] === "string" ? record["modelAnswer"] : "",
  };
}

async function describeAssignment(
  tx: TenantTx,
  ctx: ServiceCtx,
  lesson: LessonRow,
): Promise<LessonAssignment> {
  const assessment = await findAssessment(tx, ctx, lesson);
  const question = await findQuestion(tx, assessment);
  const submissionType = question ? submissionTypeOf(question.item.item_type_key) : null;

  return {
    lessonId: lesson.id,
    lessonTitle: lesson.title,
    courseId: lesson.courseId,
    editable: canEditCourseContent(lesson.courseStatus),
    lessonLive: lessonIsLive(lesson),
    instructions: unwrapArticleBody(lesson.contentJson?.["body"]) ?? "",
    dueAt: storedAssignment(lesson).dueAt,
    setup:
      assessment && question && submissionType
        ? {
            assessmentId: assessment.id,
            submissionType,
            maxMarks: question.points,
            ...guidanceOf(question.item.explanation_json),
            submissionCount: await countSubmissions(tx, assessment.id),
          }
        : null,
  };
}

export async function getLessonAssignment(
  tx: TenantTx,
  ctx: ServiceCtx,
  lessonId: string,
): Promise<{ data: LessonAssignment }> {
  const lesson = await requireAssignmentLesson(tx, ctx, lessonId);
  return { data: await describeAssignment(tx, ctx, lesson) };
}

export async function putLessonAssignment(
  tx: TenantTx,
  ctx: ServiceCtx,
  lessonId: string,
  input: PutLessonAssignmentBody,
): Promise<{ data: LessonAssignment }> {
  const lesson = await requireAssignmentLesson(tx, ctx, lessonId);
  if (!canEditCourseContent(lesson.courseStatus)) throw courseLocked();

  const assessment = await findAssessment(tx, ctx, lesson);
  const question = await findQuestion(tx, assessment);
  const itemTypeKey = ITEM_TYPE[input.submissionType];
  const sameType = question?.item.item_type_key === itemTypeKey;
  if (question && !sameType && assessment && (await countSubmissions(tx, assessment.id)) > 0) {
    throw submissionTypeFixed();
  }

  // What learners see in the submission screen; the instructions stay on the lesson.
  const contentJson = {
    stem: `Hand in your work for "${lesson.title}". The instructions are on the lesson.`,
  };
  const answerKeyJson = { rubric: input.rubric, modelAnswer: input.modelAnswer };

  let itemId: string;
  if (question && sameType) {
    const definition = resolveItemDefinition({
      itemTypeKey,
      contentJson,
      answerKeyJson,
      options: [],
    });
    const before = {
      contentJson: question.item.stem_json,
      answerKeyJson: decodeExplanationJson(question.item.explanation_json).answerKeyJson,
    };
    await itemRegistryRepository.updateItem(tx, question.item.id, {
      contentJson,
      answerKeyJson: definition.answerKeyJson,
      existingExplanationJson: question.item.explanation_json,
    });
    // Rubric changes are recorded like any question edit (audit M7).
    await auditWriter.write(
      tx,
      {
        tenantId: ctx.tenantId,
        actorMembershipId: ctx.actorMembershipId,
        platformPrincipalId: null,
        requestId: ctx.requestId,
      },
      {
        action: "item.updated",
        target: { type: "item", id: question.item.id },
        before,
        after: { contentJson, answerKeyJson: definition.answerKeyJson },
        reason: null,
        metadata: { lessonId: lesson.id, source: "course_assignment_lesson" },
      },
    );
    itemId = question.item.id;
  } else {
    const created = await itemRegistryService.createItem(tx, ctx, {
      itemTypeKey,
      contentJson,
      answerKeyJson,
      options: [],
      tags: ["assignment"],
      metadataJson: { source: "assignment_lesson", lessonId: lesson.id },
    });
    itemId = created.data.id;
  }

  await saveLessonAssessment(tx, ctx, lesson, {
    assessmentType: "assignment",
    settings: ASSIGNMENT_SETTINGS,
    questions: [{ itemId, points: input.maxMarks }],
    auditSource: "course_assignment_lesson",
  });

  // Instructions and due date live on the lesson; the rest of its content is kept.
  const assignment = { dueAt: input.dueAt ? new Date(input.dueAt).toISOString() : null };
  await tx.$executeRaw`
    update lessons
    set content_json = coalesce(content_json, '{}'::jsonb)
          || jsonb_build_object(
               'body', ${input.instructions}::text,
               'assignment', ${JSON.stringify(assignment)}::jsonb
             ),
        updated_at = now()
    where id = ${lesson.id}::uuid
  `;

  const refreshed = (await findLessonWithModuleAndCourse({ tx, lessonId })) ?? lesson;
  return { data: await describeAssignment(tx, ctx, refreshed) };
}
