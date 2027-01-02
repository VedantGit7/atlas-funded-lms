import { createUuidV7 } from "@atlas/core/id/uuid-v7";
import type { ProgressStatus } from "./lesson-progress-guards";

type Tx = {
  $queryRaw<T = unknown>(query: TemplateStringsArray, ...values: unknown[]): Promise<T>;
  $executeRaw(query: TemplateStringsArray, ...values: unknown[]): Promise<unknown>;
};

export type LessonProgressRow = {
  id: string;
  lessonId: string;
  membershipId: string;
  status: ProgressStatus;
  progressPct: number;
  lastSeenAt: Date | null;
  completedAt: Date | null;
  /** Watched ranges, the player's length and the live-class join (migration 138). */
  mediaProgress: unknown;
  /** Where the learner stopped in the video or audio (migration 138). */
  positionSeconds: number | null;
};

/** Serialize progress and course completion before reading possibly missing progress. */
export async function lockEnrollmentForProgress(args: {
  tx: Tx;
  tenantId: string;
  membershipId: string;
  enrollmentId: string;
}): Promise<boolean> {
  const rows = await args.tx.$queryRaw<Array<{ id: string }>>`
    select id::text
    from enrollments
    where id = ${args.enrollmentId}::uuid
      and tenant_id = ${args.tenantId}::uuid
      and membership_id = ${args.membershipId}::uuid
      and status = 'active'
    for update
  `;
  return rows.length > 0;
}

export async function findLessonProgress(args: {
  tx: Tx;
  lessonId: string;
  membershipId: string;
}): Promise<LessonProgressRow | null> {
  const rows = await args.tx.$queryRaw<
    Array<{
      id: string;
      lesson_id: string;
      membership_id: string;
      status: string;
      progress_pct: number;
      last_seen_at: Date | null;
      completed_at: Date | null;
      media_progress_json: unknown;
      position_seconds: number | null;
    }>
  >`
    select
      id::text,
      lesson_id::text,
      membership_id::text,
      status,
      progress_pct,
      last_seen_at,
      completed_at,
      media_progress_json,
      position_seconds
    from lesson_progress
    where lesson_id = ${args.lessonId}::uuid
      and membership_id = ${args.membershipId}::uuid
    limit 1
  `;

  const row = rows[0];
  if (!row) return null;

  return {
    id: row.id,
    lessonId: row.lesson_id,
    membershipId: row.membership_id,
    status: row.status as ProgressStatus,
    progressPct: row.progress_pct,
    lastSeenAt: row.last_seen_at,
    completedAt: row.completed_at,
    mediaProgress: row.media_progress_json,
    positionSeconds: row.position_seconds,
  };
}

/** The lesson's trading drill as a progress save needs it (competitor plan #13). */
export type LessonDrillForProgress = {
  isEnabled: boolean;
  settingsJson: unknown;
  /** The learner passed it at least once. */
  passed: boolean;
};

/**
 * findLessonProgress plus the lesson's drill in one round trip: a progress
 * save runs on every autosave and its statement budget is tested
 * (hot-path-round-trips.test.ts). Each table has at most one row per lesson
 * (and learner), so the outer joins never multiply rows.
 */
export async function findLessonProgressWithDrill(args: {
  tx: Tx;
  lessonId: string;
  membershipId: string;
}): Promise<{ progress: LessonProgressRow | null; drill: LessonDrillForProgress | null }> {
  const rows = await args.tx.$queryRaw<
    Array<{
      id: string | null;
      lesson_id: string | null;
      membership_id: string | null;
      status: string | null;
      progress_pct: number | null;
      last_seen_at: Date | null;
      completed_at: Date | null;
      media_progress_json: unknown;
      position_seconds: number | null;
      drill_id: string | null;
      drill_enabled: boolean | null;
      drill_settings: unknown;
      drill_passed: boolean;
    }>
  >`
    select
      p.id::text,
      p.lesson_id::text,
      p.membership_id::text,
      p.status,
      p.progress_pct,
      p.last_seen_at,
      p.completed_at,
      p.media_progress_json,
      p.position_seconds,
      d.id::text as drill_id,
      d.is_enabled as drill_enabled,
      d.settings_json as drill_settings,
      (
        d.id is not null and exists (
          select 1 from lesson_drill_attempts a
          where a.drill_id = d.id
            and a.membership_id = ${args.membershipId}::uuid
            and a.passed_at is not null
        )
      ) as drill_passed
    from (select 1) as one
    left join lesson_progress p
      on p.lesson_id = ${args.lessonId}::uuid
     and p.membership_id = ${args.membershipId}::uuid
    left join lesson_drills d on d.lesson_id = ${args.lessonId}::uuid
    limit 1
  `;
  const row = rows[0];
  const progress: LessonProgressRow | null =
    row?.id && row.lesson_id && row.membership_id && row.status
      ? {
          id: row.id,
          lessonId: row.lesson_id,
          membershipId: row.membership_id,
          status: row.status as ProgressStatus,
          progressPct: row.progress_pct ?? 0,
          lastSeenAt: row.last_seen_at,
          completedAt: row.completed_at,
          mediaProgress: row.media_progress_json,
          positionSeconds: row.position_seconds,
        }
      : null;
  const drill: LessonDrillForProgress | null = row?.drill_id
    ? {
        isEnabled: row.drill_enabled === true,
        settingsJson: row.drill_settings,
        passed: row.drill_passed,
      }
    : null;
  return { progress, drill };
}

/**
 * `existing` is the row findLessonProgress returned in this transaction,
 * after lockEnrollmentForProgress, so nothing else can have changed it since.
 * Passing it saves reading the same row twice on every autosave.
 */
export async function upsertLessonProgress(args: {
  tx: Tx;
  tenantId: string;
  lessonId: string;
  membershipId: string;
  status: ProgressStatus;
  progressPct: number;
  completedAt: Date | null;
  existing: LessonProgressRow | null;
  /** Left as it is when undefined. */
  mediaProgress?: Record<string, unknown> | undefined;
  /** Left as it is when undefined. */
  positionSeconds?: number | undefined;
}): Promise<LessonProgressRow> {
  const { existing } = args;
  const mediaJson = args.mediaProgress === undefined ? null : JSON.stringify(args.mediaProgress);
  const setMedia = args.mediaProgress !== undefined;
  const setPosition = args.positionSeconds !== undefined;
  const position = args.positionSeconds ?? null;

  if (existing) {
    await args.tx.$executeRaw`
      update lesson_progress
      set
        status = ${args.status},
        progress_pct = ${args.progressPct},
        last_seen_at = now(),
        completed_at = coalesce(${args.completedAt}, completed_at),
        media_progress_json = case when ${setMedia} then ${mediaJson}::jsonb else media_progress_json end,
        position_seconds = case when ${setPosition} then ${position}::int else position_seconds end,
        updated_at = now()
      where id = ${existing.id}::uuid
    `;

    return {
      ...existing,
      status: args.status,
      progressPct: args.progressPct,
      lastSeenAt: new Date(),
      completedAt: args.completedAt ?? existing.completedAt,
      mediaProgress: setMedia ? args.mediaProgress : existing.mediaProgress,
      positionSeconds: setPosition ? position : existing.positionSeconds,
    };
  }

  const id = createUuidV7();

  await args.tx.$executeRaw`
    insert into lesson_progress (
      id,
      tenant_id,
      lesson_id,
      membership_id,
      status,
      progress_pct,
      last_seen_at,
      completed_at,
      media_progress_json,
      position_seconds,
      updated_at
    )
    values (
      ${id}::uuid,
      ${args.tenantId}::uuid,
      ${args.lessonId}::uuid,
      ${args.membershipId}::uuid,
      ${args.status},
      ${args.progressPct},
      now(),
      ${args.completedAt},
      ${mediaJson}::jsonb,
      ${position}::int,
      now()
    )
  `;

  return {
    id,
    lessonId: args.lessonId,
    membershipId: args.membershipId,
    status: args.status,
    progressPct: args.progressPct,
    lastSeenAt: new Date(),
    completedAt: args.completedAt,
    mediaProgress: args.mediaProgress ?? null,
    positionSeconds: position,
  };
}

/**
 * When a member has completed every published lesson in a course, stamp their
 * enrollment's `completed_at`. Returns true when this call transitioned the
 * enrollment to completed. No-op when the course has no published lessons, when
 * lessons remain, or when the enrollment is already completed/inactive.
 */
export async function markEnrollmentCompletedIfAllLessonsDone(args: {
  tx: Tx;
  tenantId: string;
  courseId: string;
  membershipId: string;
  enrollmentId: string;
}): Promise<boolean> {
  const rows = await args.tx.$queryRaw<Array<{ published_total: bigint; completed_total: bigint }>>`
    select
      (
        select count(*)::bigint
        from lessons l
        inner join course_modules m on m.id = l.module_id and m.tenant_id = l.tenant_id
        where m.course_id = ${args.courseId}::uuid
          and m.deleted_at is null and m.status = 'PUBLISHED'
          and l.deleted_at is null and l.status = 'PUBLISHED'
      ) as published_total,
      (
        select count(*)::bigint
        from lesson_progress lp
        inner join lessons l on l.id = lp.lesson_id
        inner join course_modules m on m.id = l.module_id and m.tenant_id = l.tenant_id
        where m.course_id = ${args.courseId}::uuid
          and m.deleted_at is null and m.status = 'PUBLISHED'
          and l.deleted_at is null and l.status = 'PUBLISHED'
          and lp.tenant_id = ${args.tenantId}::uuid
          and lp.membership_id = ${args.membershipId}::uuid
          and lp.status = 'completed'
      ) as completed_total
  `;

  const row = rows[0];
  if (!row) return false;

  const publishedTotal = Number(row.published_total);
  const completedTotal = Number(row.completed_total);

  if (publishedTotal === 0 || completedTotal < publishedTotal) {
    return false;
  }

  const updated = await args.tx.$queryRaw<Array<{ id: string }>>`
    update enrollments
    set completed_at = now()
    where id = ${args.enrollmentId}::uuid
      and tenant_id = ${args.tenantId}::uuid
      and status = 'active'
      and completed_at is null
    returning id::text
  `;

  return updated.length > 0;
}

export async function countOutboxLessonCompletedEvents(args: {
  tx: Tx;
  lessonId: string;
  membershipId: string;
}): Promise<number> {
  const rows = await args.tx.$queryRaw<Array<{ count: bigint }>>`
    select count(*)::bigint as count
    from outbox_events
    where event_type = 'lesson.completed'
      and aggregate_type = 'lesson'
      and aggregate_id = ${args.lessonId}::text
      and payload_json->>'membershipId' = ${args.membershipId}
  `;

  return Number(rows[0]?.count ?? 0n);
}
