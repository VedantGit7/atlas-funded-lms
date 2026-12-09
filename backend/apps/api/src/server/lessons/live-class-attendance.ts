import type { TenantTx } from "@atlas/db";
import { recordLessonProgress } from "./lesson-progress.service";

/**
 * Live class attendance (owner, 9 Dec 2026). A learner who joined a live
 * class from its lesson completes the lesson once the class is over
 * (lesson-completion-rule.ts). Their own lesson page does it if it's still
 * open or when they come back; the worker calls this each sweep so the tick
 * also lands for a learner who joined and never returned.
 *
 * Picks learners who joined, haven't completed, are still enrolled in a
 * course that's still published, and whose class has ended by the stored start and length. The completion
 * itself goes through recordLessonProgress, which checks the class's end
 * again and publishes lesson.completed once.
 */
export async function completeAttendedLiveClasses(
  tx: TenantTx,
  ctx: { tenantId: string; requestId: string },
  limit = 25,
): Promise<number> {
  const rows = await tx.$queryRaw<Array<{ lesson_id: string; membership_id: string }>>`
    select lp.lesson_id::text, lp.membership_id::text
    from lesson_progress lp
    inner join lessons l
      on l.id = lp.lesson_id
     and l.tenant_id = lp.tenant_id
    inner join course_modules m
      on m.id = l.module_id
     and m.tenant_id = l.tenant_id
    inner join courses c
      on c.id = m.course_id
     and c.tenant_id = m.tenant_id
    where lp.tenant_id = ${ctx.tenantId}::uuid
      and lp.status <> 'completed'
      and lp.media_progress_json ? 'joinedLiveAt'
      and l.deleted_at is null
      and m.deleted_at is null
      and c.deleted_at is null
      and l.status::text = 'PUBLISHED'
      and m.status::text = 'PUBLISHED'
      and c.status::text = 'PUBLISHED'
      and exists (
        select 1 from enrollments e
        where e.tenant_id = lp.tenant_id
          and e.course_id = m.course_id
          and e.membership_id = lp.membership_id
          and e.status = 'active'
      )
      and (
        case
          when (l.content_json->'live'->>'startsAt') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T'
          then (l.content_json->'live'->>'startsAt')::timestamptz
            + (
              case
                when (l.content_json->'live'->>'durationMinutes') ~ '^[0-9]{1,4}$'
                then (l.content_json->'live'->>'durationMinutes')::int
                else 60
              end
            ) * interval '1 minute'
        end
      ) <= now()
    order by lp.updated_at
    limit ${limit}
  `;

  let completed = 0;
  for (const row of rows) {
    const result = await recordLessonProgress(
      tx,
      {
        tenantId: ctx.tenantId,
        actorMembershipId: row.membership_id,
        requestId: `${ctx.requestId}:live-attendance:${row.lesson_id}:${row.membership_id}`,
      },
      row.lesson_id,
      {},
    );
    if (result.data.status === "completed") completed += 1;
  }
  return completed;
}
