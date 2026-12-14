import type { TenantTx } from "@atlas/db";
import { auditWriter } from "@atlas/audit";
import { findRolePermissionGrant } from "@atlas/authorization";
import { outbox } from "@atlas/events";
import { loadAnswerMarks, publishMarksChanged } from "./attempt-marks";
import { describeGradeFeedback } from "./grade-feedback";
import { GRADEABLE_TASK_STATUSES } from "./grading.constants";
import {
  gradingAssignedToAllDenied,
  gradingScoreOutOfRange,
  gradingTaskNotFound,
  gradingTaskNotGradeable,
  questionNotMarkedByHand,
} from "./grading.errors";
import type { GradeTaskBody, GradingListQuery } from "./grading-schemas";
import {
  gradingRepository,
  mapDbStatusToApi,
  parseGradingResult,
  parseItemScores,
  type GradedItemScore,
  type GradingResultJson,
  type GradingTaskRow,
} from "./grading.repository";
import { attemptsRepository } from "../attempts/attempts.repository";
import { getTimelineForAttempt } from "../proctoring/proctoring.service";
import {
  assessmentsRepository,
  extractAssessmentConfig,
  readCreatedByMembershipId,
} from "../assessments/assessments.repository";
import { completeQuizLessonsForPass } from "../lessons/quiz-lesson-completion";

type ServiceCtx = {
  tenantId: string;
  actorMembershipId: string;
  requestId: string;
  idempotencyKey?: string;
};

function readStemPrompt(stemJson: unknown): string {
  if (stemJson && typeof stemJson === "object" && !Array.isArray(stemJson)) {
    const stem = (stemJson as { stem?: unknown }).stem;
    if (typeof stem === "string" && stem.trim().length > 0) {
      return stem;
    }
  }

  return "Question";
}

function distributeManualScore(args: {
  manualItems: Array<{ assessmentItemId: string; points: number }>;
  score: number;
}): Array<{ assessmentItemId: string; pointsAwarded: number }> {
  const totalManualPoints = args.manualItems.reduce((sum, item) => sum + item.points, 0);
  if (totalManualPoints <= 0 || args.manualItems.length === 0) {
    return [];
  }

  let remaining = args.score;
  const allocations: Array<{ assessmentItemId: string; pointsAwarded: number }> = [];

  for (let index = 0; index < args.manualItems.length; index += 1) {
    const item = args.manualItems[index];
    if (!item) {
      continue;
    }

    const isLast = index === args.manualItems.length - 1;
    const proportional = isLast
      ? remaining
      : Number(((args.score * item.points) / totalManualPoints).toFixed(2));
    const pointsAwarded = Math.max(0, Math.min(item.points, proportional));
    remaining = Number((remaining - pointsAwarded).toFixed(2));
    allocations.push({ assessmentItemId: item.assessmentItemId, pointsAwarded });
  }

  return allocations;
}

const roundPoints = (value: number) => Number(value.toFixed(2));

const sumPoints = (marks: readonly GradedItemScore[]) =>
  roundPoints(marks.reduce((sum, mark) => sum + mark.pointsAwarded, 0));

/**
 * Splits a total across the questions, keeping marks already given to single
 * questions (from Score review) whenever the total leaves room for them.
 */
export function spreadManualScore(args: {
  manualItems: Array<{ assessmentItemId: string; points: number }>;
  score: number;
  given: readonly GradedItemScore[];
}): GradedItemScore[] {
  const given = new Map(args.given.map((mark) => [mark.assessmentItemId, mark]));
  const withFeedback = (marks: GradedItemScore[]) =>
    marks.map((mark) => {
      const feedback = given.get(mark.assessmentItemId)?.feedback;
      return feedback ? { ...mark, feedback } : mark;
    });

  const kept = args.manualItems.flatMap((item) => given.get(item.assessmentItemId) ?? []);
  const unmarked = args.manualItems.filter((item) => !given.has(item.assessmentItemId));
  const rest = roundPoints(args.score - sumPoints(kept));
  const room = unmarked.reduce((sum, item) => sum + item.points, 0);
  if (kept.length > 0 && rest >= 0 && rest <= room) {
    const marks = new Map(
      [...kept, ...distributeManualScore({ manualItems: unmarked, score: rest })].map((mark) => [
        mark.assessmentItemId,
        mark,
      ]),
    );
    return args.manualItems.flatMap((item) => marks.get(item.assessmentItemId) ?? []);
  }
  return withFeedback(distributeManualScore({ manualItems: args.manualItems, score: args.score }));
}

/** The marks a task holds. Tasks marked before marks were kept per question share their total. */
export function marksOnTask(
  task: Pick<GradingTaskRow, "status" | "result_json"> | null,
  manualItems: Array<{ assessmentItemId: string; points: number }>,
): GradedItemScore[] {
  if (!task) return [];
  const ids = new Set(manualItems.map((item) => item.assessmentItemId));
  const marks = parseItemScores(task.result_json).filter((mark) => ids.has(mark.assessmentItemId));
  if (marks.length > 0 || task.status !== "graded") return marks;
  const result = parseGradingResult(task.result_json);
  return result ? distributeManualScore({ manualItems, score: result.score }) : [];
}

/** Whether every answer marked by hand has its mark. Questions added after the attempt don't count. */
export function isMarkingComplete(
  manualItems: ReadonlyArray<{ assessmentItemId: string; answerJson: unknown }>,
  marks: readonly GradedItemScore[],
): boolean {
  const marked = new Set(marks.map((mark) => mark.assessmentItemId));
  return manualItems.every((item) => item.answerJson == null || marked.has(item.assessmentItemId));
}

async function isAdminBypass(tx: TenantTx, ctx: ServiceCtx): Promise<boolean> {
  const grant = await findRolePermissionGrant({
    tx,
    tenantId: ctx.tenantId,
    membershipId: ctx.actorMembershipId,
    permissionKey: "assessment.grade",
  });

  const roleKeys = grant?.roleKeys ?? [];
  return roleKeys.includes("owner") || roleKeys.includes("admin");
}

function computeScorePercent(earned: number, possible: number): number | null {
  if (possible <= 0) {
    return null;
  }

  return Number(((earned / possible) * 100).toFixed(4));
}

function mapQueueItem(row: Awaited<ReturnType<typeof gradingRepository.listTasks>>[number]) {
  return {
    id: row.id,
    status: mapDbStatusToApi(row.status),
    assessmentTitle: row.assessment_title,
    // A learner without a display name is shown by email, not as "Learner" (QA review 2 H15).
    learnerDisplayName: row.learner_display_name?.trim() || row.learner_email || "Learner",
    learnerEmail: row.learner_email,
    itemType: row.item_type_key,
    possiblePoints: Number(row.manual_possible_points ?? 0),
    submittedAt: row.submitted_at?.toISOString() ?? null,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export async function listGradingTasks(tx: TenantTx, ctx: ServiceCtx, query: GradingListQuery) {
  const includeAll = query.assignedTo === "all";

  if (includeAll && !(await isAdminBypass(tx, ctx))) {
    throw gradingAssignedToAllDenied();
  }

  const rows = await gradingRepository.listTasks(tx, {
    tenantId: ctx.tenantId,
    actorMembershipId: ctx.actorMembershipId,
    includeAll,
    ...(query.status != null ? { status: query.status } : {}),
    ...(query.assessmentId != null ? { assessmentId: query.assessmentId } : {}),
    ...(query.learnerMembershipId != null
      ? { learnerMembershipId: query.learnerMembershipId }
      : {}),
    ...(query.q != null ? { q: query.q } : {}),
    limit: query.limit,
    ...(query.cursor != null ? { cursor: query.cursor } : {}),
  });

  const hasMore = rows.length > query.limit;
  const data = hasMore ? rows.slice(0, query.limit) : rows;
  const lastItem = data.at(-1);

  return {
    data: data.map(mapQueueItem),
    page: {
      nextCursor: hasMore && lastItem != null ? lastItem.id : null,
      hasMore,
    },
  };
}

export async function getGradingTaskDetail(tx: TenantTx, ctx: ServiceCtx, taskId: string) {
  const task = await gradingRepository.findById(tx, taskId);
  if (!task || task.tenant_id !== ctx.tenantId) {
    throw gradingTaskNotFound();
  }

  const attempt = await gradingRepository.loadAttemptSummary(tx, task.attempt_id);
  if (!attempt) {
    throw gradingTaskNotFound();
  }

  const assessment = await gradingRepository.loadAssessmentSummary(tx, attempt.assessmentId);
  if (!assessment) {
    throw gradingTaskNotFound();
  }

  const manualAnswers = await gradingRepository.loadManualAnswerRows(tx, {
    attemptId: attempt.id,
    assessmentId: attempt.assessmentId,
    askedItemIds: attempt.askedItemIds,
  });
  const manualPossiblePoints = manualAnswers.reduce((sum, item) => sum + item.points, 0);
  const existingResult = parseGradingResult(task.result_json);
  const learner = await gradingRepository.loadLearnerIdentity(tx, attempt.membershipId);
  const asked = attempt.askedItemIds ? new Set(attempt.askedItemIds) : null;
  const questionIds = (await assessmentsRepository.listAssessmentItems(tx, attempt.assessmentId))
    .map((row) => row.id)
    .filter((id) => !asked || asked.has(id));
  const proctoring = await getTimelineForAttempt(tx, ctx, attempt.id);

  return {
    data: {
      id: task.id,
      status: mapDbStatusToApi(task.status),
      assessment: {
        id: assessment.id,
        title: assessment.title,
        assessmentType: assessment.assessmentType,
      },
      attempt: {
        id: attempt.id,
        status: attempt.status,
        submittedAt: attempt.submittedAt?.toISOString() ?? null,
        scorePercent: attempt.scorePct,
      },
      learner: {
        membershipId: attempt.membershipId,
        displayName: learner.displayName,
        email: learner.email,
      },
      answers: manualAnswers.map((item) => ({
        assessmentItemId: item.assessmentItemId,
        itemType: item.itemTypeKey,
        prompt: readStemPrompt(item.stemJson),
        content: item.stemJson,
        learnerAnswer: item.answerJson,
        possiblePoints: item.points,
        guidance: item.guidance,
        pointsAwarded:
          existingResult?.itemScores?.find(
            (entry) => entry.assessmentItemId === item.assessmentItemId,
          )?.pointsAwarded ??
          item.pointsAwarded ??
          null,
      })),
      possiblePoints: manualPossiblePoints,
      // Marks on single questions so far aren't the attempt's grade yet.
      existingGrade:
        existingResult && task.status === "graded"
          ? {
              score: existingResult.score,
              feedback: describeGradeFeedback(existingResult, questionIds),
              ...(existingResult.rubricJson ? { rubricJson: existingResult.rubricJson } : {}),
              ...(existingResult.graderNotesJson
                ? { graderNotesJson: existingResult.graderNotesJson }
                : {}),
              gradedAt: existingResult.gradedAt,
            }
          : null,
      proctoringTimeline: proctoring.timeline,
      proctoringReport: proctoring.report
        ? {
            id: proctoring.report.id,
            summary: proctoring.report.summary ?? "Advisory proctoring report.",
            riskScore: proctoring.report.riskScore,
            riskBand: proctoring.report.riskBand,
            generatedAt: proctoring.report.generatedAt,
          }
        : null,
      createdAt: task.created_at.toISOString(),
      updatedAt: task.updated_at.toISOString(),
    },
  };
}

function buildGradeReplayResult(args: {
  taskId: string;
  attemptId: string;
  result: GradingResultJson;
  attemptStatus: string;
  scorePercent: number | null;
}) {
  return {
    data: {
      gradingTaskId: args.taskId,
      status: "GRADED" as const,
      score: args.result.score,
      possiblePoints: args.result.possiblePoints,
      feedback: args.result.feedback,
      attemptId: args.attemptId,
      attemptStatus: args.attemptStatus,
      scorePercent: args.scorePercent,
      gradedAt: args.result.gradedAt,
    },
  };
}

export async function gradeGradingTask(
  tx: TenantTx,
  ctx: ServiceCtx,
  taskId: string,
  input: GradeTaskBody,
) {
  const task = await gradingRepository.findById(tx, taskId);
  if (!task || task.tenant_id !== ctx.tenantId) {
    throw gradingTaskNotFound();
  }

  const attempt = await gradingRepository.loadAttemptSummary(tx, task.attempt_id);
  if (!attempt) {
    throw gradingTaskNotFound();
  }

  const manualPossiblePoints = await gradingRepository.sumManualPossiblePoints(
    tx,
    attempt.assessmentId,
    attempt.askedItemIds,
  );
  const idempotencyKey = ctx.idempotencyKey ?? input.idempotencyKey;
  const existingResult = parseGradingResult(task.result_json);

  if (task.status === "graded") {
    if (idempotencyKey && existingResult?.idempotencyKey === idempotencyKey) {
      return buildGradeReplayResult({
        taskId: task.id,
        attemptId: attempt.id,
        result: existingResult,
        attemptStatus: attempt.status,
        scorePercent: attempt.scorePct,
      });
    }

    throw gradingTaskNotGradeable("This grading task has already been graded.");
  }

  if (!GRADEABLE_TASK_STATUSES.has(task.status)) {
    throw gradingTaskNotGradeable();
  }

  if (input.score > manualPossiblePoints) {
    throw gradingScoreOutOfRange();
  }

  const manualAnswers = await gradingRepository.loadManualAnswerRows(tx, {
    attemptId: attempt.id,
    assessmentId: attempt.assessmentId,
    askedItemIds: attempt.askedItemIds,
  });
  const itemScores = spreadManualScore({
    manualItems: manualAnswers.map((item) => ({
      assessmentItemId: item.assessmentItemId,
      points: item.points,
    })),
    score: input.score,
    given: marksOnTask(task, manualAnswers),
  });

  const resultJson: GradingResultJson = {
    score: input.score,
    feedback: input.feedback,
    possiblePoints: manualPossiblePoints,
    graderMembershipId: ctx.actorMembershipId,
    gradedAt: new Date().toISOString(),
    itemScores,
    ...(idempotencyKey ? { idempotencyKey } : {}),
    ...(input.rubricJson ? { rubricJson: input.rubricJson } : {}),
    ...(input.graderNotesJson ? { graderNotesJson: input.graderNotesJson } : {}),
  };

  const recorded = await recordGrade(tx, ctx, {
    task,
    attempt,
    resultJson,
    firstItemId: manualAnswers[0]?.assessmentItemId ?? null,
    ...(idempotencyKey ? { idempotencyKey } : {}),
    ...(input.rubricJson ? { rubricJson: input.rubricJson } : {}),
  });

  return buildGradeReplayResult({
    taskId: task.id,
    attemptId: attempt.id,
    result: resultJson,
    attemptStatus: recorded.attemptStatus,
    scorePercent: recorded.scorePercent,
  });
}

type AttemptSummary = NonNullable<Awaited<ReturnType<typeof gradingRepository.loadAttemptSummary>>>;

/**
 * Records a finished marking: the task, the attempt's score, the audit entry,
 * and what a grade sets off (the notice, XP, certificates, lesson completion).
 * Used by the grading queue and by Score review, so both behave the same.
 */
async function recordGrade(
  tx: TenantTx,
  ctx: ServiceCtx,
  args: {
    task: GradingTaskRow;
    attempt: AttemptSummary;
    resultJson: GradingResultJson;
    firstItemId: string | null;
    idempotencyKey?: string;
    rubricJson?: Record<string, unknown>;
  },
): Promise<{ attemptStatus: "GRADED" | "SUBMITTED"; scorePercent: number | null }> {
  const { task, attempt, resultJson, idempotencyKey } = args;
  const objectiveEarned = await gradingRepository.sumObjectivePointsAwarded(tx, attempt.id);
  const totalPossible = await gradingRepository.sumTotalPossiblePoints(
    tx,
    attempt.assessmentId,
    attempt.askedItemIds,
  );
  // Negative marks can take the total down to zero, not below.
  const totalEarned = Math.max(0, objectiveEarned + resultJson.score);
  const scorePercent = computeScorePercent(totalEarned, totalPossible);

  const assessment = await assessmentsRepository.findById(tx, attempt.assessmentId);
  const passMark = assessment
    ? extractAssessmentConfig(assessment.config_json).passMarkPercent
    : null;
  const isPass = (score: number | null) => score != null && passMark != null && score >= passMark;
  const passed = isPass(scorePercent);
  const wasGraded = task.status === "graded";
  const passedBefore =
    wasGraded &&
    (parseGradingResult(task.result_json)?.everPassed === true || isPass(attempt.scorePct));

  const marksBefore = await loadAnswerMarks(tx, attempt.id);
  await gradingRepository.updateTaskGraded(tx, {
    taskId: task.id,
    resultJson: { ...resultJson, everPassed: passed || passedBefore },
    ...(args.rubricJson ? { rubricJson: args.rubricJson } : {}),
  });
  await publishMarksChanged(tx, ctx, {
    attemptId: attempt.id,
    assessmentId: attempt.assessmentId,
    membershipId: attempt.membershipId,
    before: marksBefore,
    after: await loadAnswerMarks(tx, attempt.id),
    passedBefore: isPass(attempt.scorePct),
    passedAfter: passed,
  });

  const pendingTasks = await gradingRepository.countPendingTasksForAttempt(tx, attempt.id);
  const nextAttemptStatus = pendingTasks === 0 ? "GRADED" : "SUBMITTED";

  await gradingRepository.updateAttemptAfterGrading(tx, {
    attemptId: attempt.id,
    status: nextAttemptStatus,
    scorePercent,
  });

  await auditWriter.write(
    tx,
    {
      tenantId: ctx.tenantId,
      actorMembershipId: ctx.actorMembershipId,
      platformPrincipalId: null,
      requestId: ctx.requestId,
    },
    {
      action: "assessment.grade_changed",
      target: { type: "grading_task", id: task.id },
      before: { status: task.status, ...(wasGraded ? { scorePercent: attempt.scorePct } : {}) },
      after: {
        status: "graded",
        score: resultJson.score,
        possiblePoints: resultJson.possiblePoints,
      },
      reason: null,
      metadata: {
        gradingTaskId: task.id,
        assessmentId: attempt.assessmentId,
        attemptId: attempt.id,
        learnerMembershipId: attempt.membershipId,
        itemId: args.firstItemId,
      },
    },
  );

  // XP counts every graded event, so a changed mark sends one only when it
  // turns the attempt into its first pass.
  if (!wasGraded || (passed && !passedBefore)) {
    await outbox.publish(tx, {
      ctx: {
        tenantId: ctx.tenantId,
        actorMembershipId: ctx.actorMembershipId,
        requestId: ctx.requestId,
      },
      eventType: "assessment.graded",
      aggregateType: "attempt",
      aggregateId: attempt.id,
      payload: {
        assessmentId: attempt.assessmentId,
        attemptId: attempt.id,
        gradingTaskId: task.id,
        itemId: args.firstItemId,
        learnerMembershipId: attempt.membershipId,
        graderMembershipId: ctx.actorMembershipId,
        score: resultJson.score,
        possiblePoints: resultJson.possiblePoints,
        attemptState: nextAttemptStatus,
        requestId: ctx.requestId,
      },
      idempotencyKey: idempotencyKey
        ? `${idempotencyKey}:assessment.graded:${task.id}`
        : `${ctx.requestId}:assessment.graded:${task.id}`,
    });
  }

  // A pass completes the quiz's lessons, as an automatic grade does (QA review 2 H23).
  if (nextAttemptStatus === "GRADED" && passed) {
    await completeQuizLessonsForPass(tx, ctx, {
      assessmentId: attempt.assessmentId,
      membershipId: attempt.membershipId,
    });
  }

  return { attemptStatus: nextAttemptStatus, scorePercent };
}

/**
 * Marks single questions of an attempt (Score review). The marks go on the
 * attempt's grading task, because submitted answers can't be changed. The
 * attempt is graded once every answer marked by hand has its mark; after that,
 * a mark can still be changed.
 *
 * `feedback` left out keeps the question's feedback; an empty one removes it.
 */
export async function markAttemptQuestions(
  tx: TenantTx,
  ctx: ServiceCtx,
  args: {
    attemptId: string;
    items: Array<{
      assessmentItemId: string;
      pointsAwarded: number;
      feedback?: string | undefined;
    }>;
  },
): Promise<{ attemptStatus: "GRADED" | "SUBMITTED"; scorePercent: number | null }> {
  // Locked, so two people marking different questions keep each other's marks.
  await attemptsRepository.findByIdForUpdate(tx, args.attemptId);
  const attempt = await gradingRepository.loadAttemptSummary(tx, args.attemptId);
  if (!attempt) {
    throw gradingTaskNotFound();
  }

  const manualAnswers = await gradingRepository.loadManualAnswerRows(tx, {
    attemptId: attempt.id,
    assessmentId: attempt.assessmentId,
    askedItemIds: attempt.askedItemIds,
  });
  const pointsById = new Map(manualAnswers.map((item) => [item.assessmentItemId, item.points]));
  for (const item of args.items) {
    const points = pointsById.get(item.assessmentItemId);
    if (points === undefined) throw questionNotMarkedByHand();
    if (item.pointsAwarded < 0 || item.pointsAwarded > points) throw gradingScoreOutOfRange();
  }

  let task = await gradingRepository.findCurrentForAttempt(tx, attempt.id);
  if (!task) {
    const assessment = await assessmentsRepository.findById(tx, attempt.assessmentId);
    await attemptsRepository.insertGradingTask(tx, {
      tenantId: ctx.tenantId,
      attemptId: attempt.id,
      assignedToMembershipId: assessment ? readCreatedByMembershipId(assessment.config_json) : null,
    });
    task = await gradingRepository.findCurrentForAttempt(tx, attempt.id);
    if (!task) throw gradingTaskNotFound();
  }

  const existing = parseGradingResult(task.result_json);
  const marks = new Map(
    marksOnTask(task, manualAnswers).map((mark) => [mark.assessmentItemId, mark]),
  );
  // With one question to mark, its feedback is the attempt's.
  const single = manualAnswers.length === 1;
  let overallFeedback = existing?.feedback ?? "";
  for (const item of args.items) {
    const kept = marks.get(item.assessmentItemId)?.feedback;
    const feedback = item.feedback === undefined ? kept : item.feedback.trim();
    if (single && item.feedback !== undefined) overallFeedback = item.feedback.trim();
    marks.set(item.assessmentItemId, {
      assessmentItemId: item.assessmentItemId,
      pointsAwarded: item.pointsAwarded,
      ...(feedback && !single ? { feedback } : {}),
    });
  }
  const itemScores = manualAnswers.flatMap((item) => marks.get(item.assessmentItemId) ?? []);

  const resultJson: GradingResultJson = {
    score: sumPoints(itemScores),
    feedback: overallFeedback,
    possiblePoints: manualAnswers.reduce((sum, item) => sum + item.points, 0),
    graderMembershipId: ctx.actorMembershipId,
    gradedAt: new Date().toISOString(),
    itemScores,
    ...(existing?.rubricJson ? { rubricJson: existing.rubricJson } : {}),
    ...(existing?.graderNotesJson ? { graderNotesJson: existing.graderNotesJson } : {}),
  };

  if (isMarkingComplete(manualAnswers, itemScores)) {
    return recordGrade(tx, ctx, {
      task,
      attempt,
      resultJson,
      firstItemId: manualAnswers[0]?.assessmentItemId ?? null,
    });
  }

  await gradingRepository.updateTaskInProgress(tx, { taskId: task.id, resultJson });
  await auditWriter.write(
    tx,
    {
      tenantId: ctx.tenantId,
      actorMembershipId: ctx.actorMembershipId,
      platformPrincipalId: null,
      requestId: ctx.requestId,
    },
    {
      action: "assessment.grade_changed",
      target: { type: "grading_task", id: task.id },
      before: { status: task.status },
      after: {
        status: "in_progress",
        score: resultJson.score,
        possiblePoints: resultJson.possiblePoints,
      },
      reason: null,
      metadata: {
        gradingTaskId: task.id,
        assessmentId: attempt.assessmentId,
        attemptId: attempt.id,
        learnerMembershipId: attempt.membershipId,
        markedCount: itemScores.length,
        questionCount: manualAnswers.length,
      },
    },
  );
  return { attemptStatus: "SUBMITTED", scorePercent: attempt.scorePct };
}

export { distributeManualScore, computeScorePercent, isAdminBypass as isGradingAdminBypass };
