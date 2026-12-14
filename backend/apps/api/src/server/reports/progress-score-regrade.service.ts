import type { TenantTx } from "@atlas/db";
import { auditWriter } from "@atlas/audit";
import type { ServiceCtx } from "@atlas/domain/shared/domain.types";
import {
  regradeScoreAttemptsResponseSchema,
  type RegradeScoreAttemptsBody,
} from "@atlas/domain/reports/progress-score-roster.dto";
import { progressScoreAssessmentNotFound } from "@atlas/domain/reports/progress-score-roster.errors";
import {
  extractAssessmentConfig,
  readCreatedByMembershipId,
} from "../assessments/assessments.repository";
import { scoreAttempt, type ScoringItem } from "../assessments/scoring.service";
import { attemptsRepository } from "../attempts/attempts.repository";
import { itemsInAttempt, readPresentationOrder } from "../attempts/presentation-order";
import { loadAnswerMarks, publishMarksChanged } from "../grading/attempt-marks";
import { gradingRepository, parseGradingResult } from "../grading/grading.repository";
import { computeScorePercent, isMarkingComplete, marksOnTask } from "../grading/grading.service";
import { decodeExplanationJson } from "../item-registry/item-registry.repository";
import { completeQuizLessonsForPass } from "../lessons/quiz-lesson-completion";
import { sendScoreRosterMessage } from "./progress-score-roster-actions.service";

async function loadScoringItems(tx: TenantTx, assessmentId: string): Promise<ScoringItem[]> {
  const rows = await tx.$queryRaw<
    Array<{
      assessment_item_id: string;
      item_id: string;
      item_type_key: string;
      points: number;
      explanation_json: unknown;
    }>
  >`
    select
      ai.id::text as assessment_item_id,
      ai.item_id::text as item_id,
      i.item_type_key,
      ai.points::float as points,
      i.explanation_json
    from assessment_items ai
    join items i on i.id = ai.item_id and i.tenant_id = ai.tenant_id
    where ai.assessment_id = ${assessmentId}::uuid
      and ai.tenant_id = current_setting('app.tenant_id', true)::uuid
      and i.deleted_at is null
    order by ai.position asc
  `;

  if (rows.length === 0) return [];

  const options = await tx.$queryRaw<
    Array<{
      item_id: string;
      id: string;
      is_correct: boolean | null;
      position: number;
    }>
  >`
    select item_id::text as item_id, id::text as id, is_correct, position
    from item_options
    where tenant_id = current_setting('app.tenant_id', true)::uuid
      and item_id = any(${rows.map((r) => r.item_id)}::uuid[])
    order by item_id, position
  `;
  const optionsByItem = new Map<string, ScoringItem["options"]>();
  for (const option of options) {
    const list = optionsByItem.get(option.item_id) ?? [];
    list.push({
      id: option.id,
      isCorrect: option.is_correct,
      position: option.position,
    });
    optionsByItem.set(option.item_id, list);
  }

  return rows.map((row) => {
    const { answerKeyJson } = decodeExplanationJson(row.explanation_json);
    return {
      assessmentItemId: row.assessment_item_id,
      itemId: row.item_id,
      itemTypeKey: row.item_type_key,
      points: row.points,
      answerKeyJson: answerKeyJson ?? {},
      options: optionsByItem.get(row.item_id) ?? [],
    };
  });
}

/**
 * Marks attempts again against the current answer keys. The new automatic
 * marks are kept on the attempt, because submitted answers can't be changed;
 * marks given by hand stay as they are.
 */
export async function regradeScoreAttempts(
  tx: TenantTx,
  ctx: ServiceCtx,
  assessmentId: string,
  input: RegradeScoreAttemptsBody,
) {
  const meta = await tx.$queryRaw<Array<{ title: string; config_json: unknown }>>`
    select title, config_json
    from assessments
    where id = ${assessmentId}::uuid
      and deleted_at is null
    limit 1
  `;
  if (!meta[0]) throw progressScoreAssessmentNotFound();

  const config =
    meta[0].config_json &&
    typeof meta[0].config_json === "object" &&
    !Array.isArray(meta[0].config_json)
      ? (meta[0].config_json as Record<string, unknown>)
      : {};
  const answerKeyVersion =
    typeof config["answerKeyVersion"] === "string"
      ? config["answerKeyVersion"]
      : typeof config["version"] === "string"
        ? config["version"]
        : "current";

  const { negativeMarkPercent, passMarkPercent } = extractAssessmentConfig(meta[0].config_json);
  const scoringItems = await loadScoringItems(tx, assessmentId);

  let attemptIds = input.attemptIds ?? [];
  if (input.scope === "all") {
    const all = await tx.$queryRaw<Array<{ id: string }>>`
      select id::text as id
      from attempts
      where tenant_id = current_setting('app.tenant_id', true)::uuid
        and assessment_id = ${assessmentId}::uuid
        and status::text in ('SUBMITTED', 'GRADED')
    `;
    attemptIds = all.map((row) => row.id);
  } else if ((input.membershipIds?.length ?? 0) > 0 && attemptIds.length === 0) {
    const latest = await tx.$queryRaw<Array<{ id: string }>>`
      select distinct on (membership_id) id::text as id
      from attempts
      where tenant_id = current_setting('app.tenant_id', true)::uuid
        and assessment_id = ${assessmentId}::uuid
        and membership_id = any(${input.membershipIds ?? []}::uuid[])
        and status::text in ('SUBMITTED', 'GRADED')
      order by membership_id, coalesce(submitted_at, graded_at, started_at) desc
    `;
    attemptIds = latest.map((row) => row.id);
  }

  let regradedCount = 0;
  let skippedCount = 0;
  const membershipIds = new Set<string>();

  for (const attemptId of attemptIds) {
    const attemptRows = await tx.$queryRaw<
      Array<{
        id: string;
        membership_id: string;
        status: string;
        score_pct: number | null;
        metadata_json: unknown;
      }>
    >`
      select
        id::text as id,
        membership_id::text as membership_id,
        status::text as status,
        score_pct::float as score_pct,
        metadata_json
      from attempts
      where id = ${attemptId}::uuid
        and assessment_id = ${assessmentId}::uuid
        and tenant_id = current_setting('app.tenant_id', true)::uuid
      limit 1
      for update
    `;
    const attempt = attemptRows[0];
    if (!attempt || attempt.status === "VOIDED" || attempt.status === "STARTED") {
      skippedCount += 1;
      continue;
    }

    const marksBefore = await loadAnswerMarks(tx, attemptId);
    const answers = await tx.$queryRaw<Array<{ assessment_item_id: string; answer_json: unknown }>>`
      select assessment_item_id::text as assessment_item_id, answer_json
      from attempt_answers
      where attempt_id = ${attemptId}::uuid
        and tenant_id = current_setting('app.tenant_id', true)::uuid
    `;
    const answerMap = new Map<string, Record<string, unknown> | null>();
    for (const answer of answers) {
      answerMap.set(
        answer.assessment_item_id,
        answer.answer_json &&
          typeof answer.answer_json === "object" &&
          !Array.isArray(answer.answer_json)
          ? (answer.answer_json as Record<string, unknown>)
          : null,
      );
    }

    // Marked on the questions this attempt asked (a random draw asks some),
    // with the quiz's negative marking.
    const presentation =
      attempt.metadata_json &&
      typeof attempt.metadata_json === "object" &&
      !Array.isArray(attempt.metadata_json)
        ? (attempt.metadata_json as Record<string, unknown>)["presentation"]
        : undefined;
    const asked = itemsInAttempt(
      scoringItems.map((item) => ({ ...item, id: item.assessmentItemId })),
      readPresentationOrder(presentation),
    );
    const scored = scoreAttempt({
      items: asked,
      answers: answerMap,
      negativeMarkPercent,
    });

    const manualIds = new Set(
      scored.itemResults.flatMap((item) =>
        item.requiresManualGrading ? [item.assessmentItemId] : [],
      ),
    );
    const regradedMarks: Record<string, { isCorrect: boolean | null; pointsAwarded: number }> = {};
    let objectiveEarned = 0;
    for (const item of scored.itemResults) {
      if (item.requiresManualGrading) continue;
      objectiveEarned += item.pointsAwarded;
      regradedMarks[item.assessmentItemId] = {
        isCorrect: item.isCorrect,
        pointsAwarded: item.pointsAwarded,
      };
    }

    let manualEarned = 0;
    let marked = true;
    if (manualIds.size === 0) {
      await gradingRepository.cancelPendingTasksForAttempt(tx, attemptId);
    } else {
      const manualItems = asked
        .filter((item) => manualIds.has(item.assessmentItemId))
        .map((item) => ({
          assessmentItemId: item.assessmentItemId,
          points: item.points,
          answerJson: answerMap.has(item.assessmentItemId) ? {} : null,
        }));
      const task = await gradingRepository.findCurrentForAttempt(tx, attemptId);
      const marks = marksOnTask(task, manualItems);
      marked = task?.status === "graded" && isMarkingComplete(manualItems, marks);
      manualEarned = marks.reduce((sum, mark) => sum + mark.pointsAwarded, 0);
      if (!task) {
        await attemptsRepository.insertGradingTask(tx, {
          tenantId: ctx.tenantId,
          attemptId,
          assignedToMembershipId: readCreatedByMembershipId(meta[0].config_json),
        });
      } else if (!marked && task.status === "graded") {
        // The new answer key leaves a question to mark by hand, so the task opens again.
        const result = parseGradingResult(task.result_json);
        if (result) {
          await gradingRepository.updateTaskInProgress(tx, {
            taskId: task.id,
            resultJson: { ...result, itemScores: marks },
          });
        }
      }
    }

    // Negative marks can take the total down to zero, not below.
    const scorePercent = marked
      ? (computeScorePercent(
          Math.max(0, objectiveEarned + manualEarned),
          asked.reduce((sum, item) => sum + item.points, 0),
        ) ?? 0)
      : null;
    const nextStatus = marked ? "GRADED" : "SUBMITTED";
    const regradeJson = JSON.stringify({
      regradedMarks,
      answerKeyVersion,
      ...(manualIds.size === 0 ? { gradedManually: false } : {}),
    });
    await tx.$executeRaw`
      update attempts
      set
        score_pct = ${scorePercent},
        status = ${nextStatus}::"AttemptStatus",
        graded_at = case when ${marked} then now() else graded_at end,
        metadata_json = coalesce(metadata_json, '{}'::jsonb)
          || ${regradeJson}::jsonb
          || jsonb_build_object('regradedAt', to_jsonb(now()))
      where id = ${attemptId}::uuid
        and tenant_id = current_setting('app.tenant_id', true)::uuid
    `;
    await publishMarksChanged(tx, ctx, {
      attemptId,
      assessmentId,
      membershipId: attempt.membership_id,
      before: marksBefore,
      after: await loadAnswerMarks(tx, attemptId),
      passedBefore: attempt.score_pct != null && attempt.score_pct >= passMarkPercent,
      passedAfter: scorePercent != null && scorePercent >= passMarkPercent,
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
        target: { type: "attempt", id: attemptId },
        before: { status: attempt.status, scorePercent: attempt.score_pct },
        after: { status: nextStatus, scorePercent },
        reason: null,
        metadata: { assessmentId, learnerMembershipId: attempt.membership_id, regrade: true },
      },
    );
    // A pass completes the quiz's lessons, as any other grade does.
    if (scorePercent != null && scorePercent >= passMarkPercent) {
      await completeQuizLessonsForPass(tx, ctx, {
        assessmentId,
        membershipId: attempt.membership_id,
      });
    }
    membershipIds.add(attempt.membership_id);
    regradedCount += 1;
  }

  let notifiedCount = 0;
  if (input.notifyLearners && membershipIds.size > 0) {
    try {
      const result = await sendScoreRosterMessage(tx, ctx, {
        assessmentId,
        membershipIds: [...membershipIds],
        subject: `Your ${meta[0].title} score was updated`,
        message: `Your attempt for "${meta[0].title}" was regraded against the corrected answers. Please review your updated result.`,
      });
      notifiedCount = result.data.deliveredCount;
    } catch {
      notifiedCount = 0;
    }
  }

  return regradeScoreAttemptsResponseSchema.parse({
    data: {
      assessmentId,
      regradedCount,
      skippedCount,
      answerKeyVersion,
      notifiedCount,
    },
  });
}
