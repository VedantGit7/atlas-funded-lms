import type { TenantTx } from "@atlas/db";
import { loadQuizSummary } from "../lessons/quiz-summary";
import type { MyRetakeWait, MyRetakeWaitsResponse } from "./retake-waits.schemas";

type ServiceCtx = { tenantId: string; actorMembershipId: string };

/** The longest wait an academy can set (720 hours); older attempts can't still be waiting. */
const LONGEST_WAIT_MS = 720 * 3_600_000;
const MAX_ITEMS = 10;

/**
 * The learner's quizzes and tests that are waiting before the next attempt
 * opens. Only those with attempts left, not yet passed and not in progress
 * (the same rules as the quiz card's countdown).
 */
export async function listMyRetakeWaits(
  tx: TenantTx,
  ctx: ServiceCtx,
  now: Date = new Date(),
): Promise<MyRetakeWaitsResponse> {
  const recent = await tx.attempt.findMany({
    where: {
      membership_id: ctx.actorMembershipId,
      status: { notIn: ["ABANDONED", "VOIDED", "STARTED"] },
      submitted_at: { gte: new Date(now.getTime() - LONGEST_WAIT_MS) },
    },
    orderBy: { submitted_at: "desc" },
    select: { assessment_id: true },
    take: 200,
  });
  const assessmentIds = [...new Set(recent.map((row) => row.assessment_id))].slice(0, 25);

  const waiting: Array<Omit<MyRetakeWait, "lesson">> = [];
  for (const assessmentId of assessmentIds) {
    const summary = await loadQuizSummary(tx, {
      tenantId: ctx.tenantId,
      assessmentId,
      membershipId: ctx.actorMembershipId,
    });
    if (!summary || !summary.available || summary.passed || !summary.nextAttemptAt) continue;
    waiting.push({
      assessmentId,
      title: summary.title,
      nextAttemptAt: summary.nextAttemptAt,
      attemptsRemaining: summary.attemptsRemaining,
    });
  }
  if (waiting.length === 0) return { data: { items: [] } };

  const lessons = await findLessonsOf(
    tx,
    waiting.map((item) => item.assessmentId),
  );
  const items = waiting
    .sort((a, b) => a.nextAttemptAt.localeCompare(b.nextAttemptAt))
    .slice(0, MAX_ITEMS)
    .map((item) => ({ ...item, lesson: lessons.get(item.assessmentId) ?? null }));
  return { data: { items } };
}

/** The first published course lesson each quiz sits in. */
async function findLessonsOf(tx: TenantTx, assessmentIds: string[]) {
  const rows = await tx.$queryRaw<
    Array<{ assessment_id: string; course_id: string; course_title: string; lesson_id: string }>
  >`
    select distinct on (l.content_json->>'assessmentId')
      l.content_json->>'assessmentId' as assessment_id,
      c.id::text as course_id,
      c.title as course_title,
      l.id::text as lesson_id
    from lessons l
    inner join course_modules m on m.id = l.module_id and m.tenant_id = l.tenant_id
    inner join courses c on c.id = m.course_id and c.tenant_id = m.tenant_id
    where l.content_json->>'assessmentId' = any(${assessmentIds}::text[])
      and l.deleted_at is null
      and m.deleted_at is null
      and c.deleted_at is null
    order by l.content_json->>'assessmentId', c.created_at asc, m.position asc, l.position asc
  `;
  return new Map(
    rows.map((row) => [
      row.assessment_id,
      { courseId: row.course_id, lessonId: row.lesson_id, courseTitle: row.course_title },
    ]),
  );
}
