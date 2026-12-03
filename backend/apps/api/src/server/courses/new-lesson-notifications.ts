import type { TenantTx } from "@atlas/db";
import { describeLessonTitles } from "../notifications/learner-notification.defaults";
import { notifyLearners, uuidFromKey } from "../notifications/learner-notifications";

/**
 * "New in Futures 101: Position sizing" (QA review 2 Stage 3.6; S3.7): when
 * lessons go live in a course, its learners get one notice listing them.
 *
 * A lesson is new to learners once. Each announced lesson is marked in its
 * `content_json.learnersNotifiedAt`, and lessons learners could already see
 * are marked before they're taken away (hidden, or the course unpublished),
 * so showing them again or re-approving the course never repeats the notice.
 *
 * Usage, around anything that publishes lessons:
 *   const candidates = await lessonsNotYetLive(tx, scope);
 *   … publish …
 *   await announceNewLessons(tx, ctx, candidates);
 */

type Scope = { courseId?: string; moduleId?: string; lessonId?: string };
type Ctx = { tenantId: string; requestId: string };

/** Lessons in scope whose own status or section's status isn't live yet. */
export async function lessonsNotYetLive(tx: TenantTx, scope: Scope): Promise<string[]> {
  const courseId = scope.courseId ?? null;
  const moduleId = scope.moduleId ?? null;
  const lessonId = scope.lessonId ?? null;
  if (!courseId && !moduleId && !lessonId) return [];
  const rows = await tx.$queryRaw<Array<{ id: string }>>`
    select l.id::text
    from lessons l
    inner join course_modules m on m.id = l.module_id and m.tenant_id = l.tenant_id
    where l.deleted_at is null
      and m.deleted_at is null
      and (l.status <> 'PUBLISHED'::"PublishStatus" or m.status <> 'PUBLISHED'::"PublishStatus")
      and (${courseId}::uuid is null or m.course_id = ${courseId}::uuid)
      and (${moduleId}::uuid is null or m.id = ${moduleId}::uuid)
      and (${lessonId}::uuid is null or l.id = ${lessonId}::uuid)
  `;
  return rows.map((row) => row.id);
}

async function markNotified(tx: TenantTx, lessonIds: readonly string[]): Promise<void> {
  if (lessonIds.length === 0) return;
  // updated_at is left alone: this isn't an edit.
  await tx.$executeRaw`
    update lessons
    set content_json = jsonb_set(
      coalesce(content_json, '{}'::jsonb),
      '{learnersNotifiedAt}',
      to_jsonb(now()::text),
      true
    )
    where id = any(${[...lessonIds]}::uuid[])
      and (content_json->>'learnersNotifiedAt') is null
  `;
}

/**
 * Marks the lessons in scope that learners can see now as already known to
 * them. Call before hiding a section or lesson, or unpublishing a course.
 */
export async function markVisibleLessonsNotified(tx: TenantTx, scope: Scope): Promise<void> {
  const courseId = scope.courseId ?? null;
  const moduleId = scope.moduleId ?? null;
  const lessonId = scope.lessonId ?? null;
  if (!courseId && !moduleId && !lessonId) return;
  const rows = await tx.$queryRaw<Array<{ id: string }>>`
    select l.id::text
    from lessons l
    inner join course_modules m on m.id = l.module_id and m.tenant_id = l.tenant_id
    inner join courses c on c.id = m.course_id and c.tenant_id = m.tenant_id
    where l.deleted_at is null and l.status = 'PUBLISHED'::"PublishStatus"
      and m.deleted_at is null and m.status = 'PUBLISHED'::"PublishStatus"
      and c.deleted_at is null and c.status = 'PUBLISHED'::"PublishStatus"
      and (${courseId}::uuid is null or m.course_id = ${courseId}::uuid)
      and (${moduleId}::uuid is null or m.id = ${moduleId}::uuid)
      and (${lessonId}::uuid is null or l.id = ${lessonId}::uuid)
  `;
  await markNotified(
    tx,
    rows.map((row) => row.id),
  );
}

/**
 * After publishing: tells the course's learners about those `candidates`
 * that learners can now see and haven't been told about. Returns how many
 * lessons were announced.
 */
export async function announceNewLessons(
  tx: TenantTx,
  ctx: Ctx,
  candidates: readonly string[],
): Promise<number> {
  if (candidates.length === 0) return 0;
  const rows = await tx.$queryRaw<
    Array<{ id: string; title: string; course_id: string; course_title: string }>
  >`
    select l.id::text, l.title, c.id::text as course_id, c.title as course_title
    from lessons l
    inner join course_modules m on m.id = l.module_id and m.tenant_id = l.tenant_id
    inner join courses c on c.id = m.course_id and c.tenant_id = m.tenant_id
    where l.id = any(${[...candidates]}::uuid[])
      and l.deleted_at is null and l.status = 'PUBLISHED'::"PublishStatus"
      and m.deleted_at is null and m.status = 'PUBLISHED'::"PublishStatus"
      and c.deleted_at is null and c.status = 'PUBLISHED'::"PublishStatus"
      and (l.content_json->>'learnersNotifiedAt') is null
    order by m.position, l.position
  `;
  if (rows.length === 0) return 0;
  await markNotified(
    tx,
    rows.map((row) => row.id),
  );

  const byCourse = new Map<string, typeof rows>();
  for (const row of rows)
    byCourse.set(row.course_id, [...(byCourse.get(row.course_id) ?? []), row]);

  for (const [courseId, lessons] of byCourse) {
    const first = lessons[0];
    if (!first) continue;
    const learners = await tx.$queryRaw<Array<{ membership_id: string }>>`
      select e.membership_id::text
      from enrollments e
      where e.course_id = ${courseId}::uuid
        and e.status = 'active'
        and (e.expires_at is null or e.expires_at > now())
    `;
    if (learners.length === 0) continue;
    await notifyLearners(tx, ctx, {
      key: "learning.lesson_added",
      occurrence: uuidFromKey(
        lessons
          .map((lesson) => lesson.id)
          .sort()
          .join(","),
      ),
      membershipIds: learners.map((learner) => learner.membership_id),
      variables: {
        courseTitle: first.course_title,
        lessonTitles: describeLessonTitles(lessons.map((lesson) => lesson.title)),
      },
      actionPath: `/courses/${encodeURIComponent(courseId)}/lessons/${encodeURIComponent(first.id)}`,
    });
  }
  return rows.length;
}
