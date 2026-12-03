import { z } from "zod";
import { withTenantTx, type TenantTx } from "@atlas/db";
import type { OutboxHandler } from "@atlas/events/services/outbox-worker.service";
import { describeScore } from "./learner-notification.defaults";
import { notifyLearners } from "./learner-notifications";

/**
 * Learner notices raised from domain events (S3.7):
 *
 * - `learning.enrollment.created` (every way into a course: enrolling
 *   yourself, an admin enrolling you, a paid order, an integration) sends
 *   "You're enrolled in …". Not for a course that isn't live yet, which the
 *   learner couldn't open.
 * - `assessment.graded` sends "Your … has been marked" once the last answer
 *   needing a grader is marked (QA review 2 H17: no "graded" notification).
 *   Quizzes marked automatically show their result at once and send nothing.
 */

export const LEARNER_NOTIFICATION_DESTINATION = "notifications.learning";

export const LEARNER_NOTIFICATION_SOURCE_EVENTS = [
  "learning.enrollment.created",
  "assessment.graded",
] as const;

const enrollmentCreatedSchema = z
  .object({ enrollmentId: z.uuid(), courseId: z.uuid(), membershipId: z.uuid() })
  .loose();

const assessmentGradedSchema = z
  .object({
    attemptId: z.uuid(),
    assessmentId: z.uuid(),
    learnerMembershipId: z.uuid(),
    attemptState: z.string().optional(),
  })
  .loose();

type Ctx = { tenantId: string; requestId: string };

async function notifyEnrolled(
  tx: TenantTx,
  ctx: Ctx,
  payload: z.infer<typeof enrollmentCreatedSchema>,
) {
  const rows = await tx.$queryRaw<Array<{ title: string }>>`
    select c.title
    from enrollments e
    inner join courses c on c.id = e.course_id and c.tenant_id = e.tenant_id
    where e.id = ${payload.enrollmentId}::uuid
      and e.status = 'active'
      and c.deleted_at is null
      and c.status = 'PUBLISHED'
    limit 1
  `;
  const course = rows[0];
  if (!course) return;
  await notifyLearners(tx, ctx, {
    key: "learning.enrolled",
    occurrence: payload.enrollmentId,
    membershipIds: [payload.membershipId],
    variables: { courseTitle: course.title },
    actionPath: `/courses/${encodeURIComponent(payload.courseId)}`,
  });
}

async function notifyGraded(
  tx: TenantTx,
  ctx: Ctx,
  payload: z.infer<typeof assessmentGradedSchema>,
) {
  if (payload.attemptState !== undefined && payload.attemptState !== "GRADED") return;
  const rows = await tx.$queryRaw<Array<{ title: string; score_pct: unknown; status: string }>>`
    select a.title, t.score_pct, t.status::text as status
    from attempts t
    inner join assessments a on a.id = t.assessment_id and a.tenant_id = t.tenant_id
    where t.id = ${payload.attemptId}::uuid
      and t.membership_id = ${payload.learnerMembershipId}::uuid
    limit 1
  `;
  const attempt = rows[0];
  // Another answer still waits for a grader: the notice goes with the last one.
  if (!attempt || attempt.status !== "GRADED") return;
  const scorePercent = attempt.score_pct == null ? null : Number(attempt.score_pct);
  await notifyLearners(tx, ctx, {
    key: "learning.work_graded",
    occurrence: payload.attemptId,
    membershipIds: [payload.learnerMembershipId],
    variables: {
      assessmentTitle: attempt.title,
      score: scorePercent == null || Number.isNaN(scorePercent) ? "—" : describeScore(scorePercent),
    },
    actionPath: `/attempts/${encodeURIComponent(payload.attemptId)}/result`,
  });
}

/**
 * Events older than this send nothing. The worker gives a newly added
 * destination every past event, so the first deploy of these notices
 * replayed every enrolment and grading on staging (3 December 2026); and a
 * "You're enrolled" a day late is no use to anyone.
 */
export const LEARNER_NOTICE_MAX_EVENT_AGE_MS = 24 * 60 * 60 * 1000;

/** When the event happened, if its row is still there. */
async function eventOccurredAt(tx: TenantTx, eventId: string): Promise<Date | null> {
  const rows = await tx.$queryRaw<Array<{ occurred_at: Date }>>`
    select occurred_at from outbox_events where id = ${eventId}::uuid limit 1
  `;
  return rows[0]?.occurred_at ?? null;
}

async function isStale(tx: TenantTx, eventId: string, now: Date): Promise<boolean> {
  const occurredAt = await eventOccurredAt(tx, eventId);
  return (
    occurredAt != null && now.getTime() - occurredAt.getTime() > LEARNER_NOTICE_MAX_EVENT_AGE_MS
  );
}

export const handleLearnerNotificationOutboxEvent: OutboxHandler["handle"] = async (event) => {
  if (event.tenantId == null) return;
  const ctx = { tenantId: event.tenantId, requestId: event.requestId };
  const now = new Date();
  if (event.eventType === "learning.enrollment.created") {
    const payload = enrollmentCreatedSchema.safeParse(event.payload);
    if (!payload.success) return;
    await withTenantTx({ ...ctx, allowAnonymousTenantRead: true }, async (tx) => {
      if (await isStale(tx, event.id, now)) return;
      await notifyEnrolled(tx, ctx, payload.data);
    });
    return;
  }
  if (event.eventType === "assessment.graded") {
    const payload = assessmentGradedSchema.safeParse(event.payload);
    if (!payload.success) return;
    await withTenantTx({ ...ctx, allowAnonymousTenantRead: true }, async (tx) => {
      if (await isStale(tx, event.id, now)) return;
      await notifyGraded(tx, ctx, payload.data);
    });
  }
};

export const learnerNotificationOutboxHandlers: OutboxHandler[] = [
  {
    destinationKey: LEARNER_NOTIFICATION_DESTINATION,
    // Notices and email requests are keyed per learner and occurrence, so a
    // retry after a crash writes nothing twice.
    retryOnCrash: true,
    handle: handleLearnerNotificationOutboxEvent,
  },
];
