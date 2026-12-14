import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { TenantTx } from "@atlas/db";
import { outbox } from "@atlas/events";
import { readManualMarks } from "@atlas/domain/reports/progress-score-attempt-review.repository";

/** Published when a question's mark changes after the attempt was submitted. */
export const ASSESSMENT_MARKS_CHANGED_EVENT = "assessment.marks_changed";

export const assessmentMarksChangedPayloadSchema = z
  .object({
    attemptId: z.uuid(),
    assessmentId: z.uuid(),
    membershipId: z.uuid(),
    /**
     * How each question's correct count moves. A difference, so it adds up the
     * same whether it is counted before or after the submission itself.
     */
    items: z.array(z.object({ itemId: z.uuid(), correctDelta: z.number().int() }).strict()),
    /** 1 when the attempt now passes, -1 when it no longer does. */
    passedDelta: z.number().int().min(-1).max(1),
    tenant_id: z.never().optional(),
  })
  .strict();

export type AnswerMark = {
  itemId: string;
  maxPoints: number;
  /** Null while the answer waits to be marked by hand. */
  isCorrect: boolean | null;
  pointsAwarded: number | null;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/**
 * The marks that count now for an attempt's answers. Submitted answers can't be
 * changed, so a regrade's marks (on the attempt) and marks given by hand (on
 * the grading task, once its marking is finished) replace the submitted ones.
 *
 * The question statistics in the analytics repository follow the same order.
 */
export async function loadAnswerMarks(tx: TenantTx, attemptId: string): Promise<AnswerMark[]> {
  const rows = await tx.$queryRaw<
    Array<{
      assessment_item_id: string;
      item_id: string;
      max_points: number;
      is_correct: boolean | null;
      points_awarded: number | null;
      item_removed: boolean;
      regraded_marks: unknown;
      task_status: string | null;
      task_result: unknown;
    }>
  >`
    select
      ai.id::text as assessment_item_id,
      ai.item_id::text as item_id,
      ai.points::float as max_points,
      aa.is_correct,
      aa.points_awarded::float as points_awarded,
      (i.deleted_at is not null) as item_removed,
      at.metadata_json->'regradedMarks' as regraded_marks,
      task.status as task_status,
      task.result_json as task_result
    from attempt_answers aa
    inner join attempts at on at.id = aa.attempt_id and at.tenant_id = aa.tenant_id
    inner join assessment_items ai on ai.id = aa.assessment_item_id and ai.tenant_id = aa.tenant_id
    inner join items i on i.id = ai.item_id and i.tenant_id = ai.tenant_id
    left join lateral (
      select gt.status, gt.result_json
      from grading_tasks gt
      where gt.attempt_id = aa.attempt_id and gt.status <> 'cancelled'
      order by gt.created_at desc
      limit 1
    ) task on true
    where aa.attempt_id = ${attemptId}::uuid
    order by ai.position asc
  `;

  const automatic = new Map<string, { isCorrect: boolean | null; pointsAwarded: number | null }>();
  for (const row of rows) {
    const regraded = asRecord(row.regraded_marks);
    const entry = asRecord(regraded?.[row.assessment_item_id]);
    if (entry) {
      const { isCorrect, pointsAwarded } = entry;
      automatic.set(row.assessment_item_id, {
        isCorrect: typeof isCorrect === "boolean" ? isCorrect : null,
        pointsAwarded: typeof pointsAwarded === "number" ? pointsAwarded : null,
      });
    } else if (row.is_correct != null && (!regraded || row.item_removed)) {
      // A regrade lists every question it marked; one it left out is marked by
      // hand now, unless the question was deleted.
      automatic.set(row.assessment_item_id, {
        isCorrect: row.is_correct,
        pointsAwarded: row.points_awarded,
      });
    }
  }

  const first = rows[0];
  const manual = readManualMarks(
    first?.task_status === "graded" ? { status: "graded", resultJson: first.task_result } : null,
    rows
      .filter((row) => !automatic.has(row.assessment_item_id))
      .map((row) => ({ id: row.assessment_item_id, points: row.max_points })),
  );

  return rows.map((row) => {
    const base = { itemId: row.item_id, maxPoints: row.max_points };
    const mark = automatic.get(row.assessment_item_id);
    if (mark) return { ...base, ...mark };
    const points = manual.get(row.assessment_item_id)?.points;
    return points === undefined
      ? { ...base, isCorrect: null, pointsAwarded: null }
      : { ...base, isCorrect: points >= row.max_points, pointsAwarded: points };
  });
}

/** Tells skill scores and Analytics about marks that changed. Silent when nothing did. */
export async function publishMarksChanged(
  tx: TenantTx,
  ctx: { tenantId: string; actorMembershipId: string; requestId: string },
  args: {
    attemptId: string;
    assessmentId: string;
    membershipId: string;
    before: readonly AnswerMark[];
    after: readonly AnswerMark[];
    passedBefore: boolean;
    passedAfter: boolean;
  },
): Promise<void> {
  const before = new Map(args.before.map((mark) => [mark.itemId, mark]));
  const items = args.after.flatMap((mark) => {
    const previous = before.get(mark.itemId);
    if (previous?.isCorrect === mark.isCorrect && previous.pointsAwarded === mark.pointsAwarded) {
      return [];
    }
    const correctDelta = Number(mark.isCorrect === true) - Number(previous?.isCorrect === true);
    return [{ itemId: mark.itemId, correctDelta }];
  });
  const passedDelta = Number(args.passedAfter) - Number(args.passedBefore);
  if (items.length === 0 && passedDelta === 0) return;

  await outbox.publish(tx, {
    ctx,
    eventType: ASSESSMENT_MARKS_CHANGED_EVENT,
    aggregateType: "attempt",
    aggregateId: args.attemptId,
    payload: {
      attemptId: args.attemptId,
      assessmentId: args.assessmentId,
      membershipId: args.membershipId,
      items,
      passedDelta,
    },
    // Every change counts, also two for one attempt in one request.
    idempotencyKey: `${ctx.requestId}:${ASSESSMENT_MARKS_CHANGED_EVENT}:${randomUUID()}`,
  });
}
