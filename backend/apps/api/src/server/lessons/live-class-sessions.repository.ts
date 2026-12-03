import { randomUUID } from "node:crypto";
import type { TenantTx } from "@atlas/db";
import type { LiveClassReminderKey } from "./live-class.contract";

/**
 * Each scheduled live class lesson has one row in `live_sessions` (S3.6), so
 * the worker can find classes about to start and record which reminders went
 * out without writing to the lesson, and so lesson classes show up in the
 * live-class reports beside the ones made there. The lesson stays the source
 * of truth for what learners see; this row follows it on every save.
 */

export type LessonLiveSessionMetadata = {
  source: "lesson";
  lessonId: string;
  durationMinutes: number;
  timeZone: string;
  reminders: LiveClassReminderKey[];
  /** Reminders already sent for the start time in `for`; a new start clears them. */
  remindersSent: { for: string; keys: LiveClassReminderKey[] };
};

export type LessonLiveSessionRow = {
  id: string;
  course_id: string | null;
  status: string;
  scheduled_at: Date | null;
  metadata: LessonLiveSessionMetadata;
};

function readMetadata(value: unknown): LessonLiveSessionMetadata | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const meta = value as Record<string, unknown>;
  if (meta["source"] !== "lesson" || typeof meta["lessonId"] !== "string") return null;
  const sent =
    meta["remindersSent"] && typeof meta["remindersSent"] === "object"
      ? (meta["remindersSent"] as Record<string, unknown>)
      : {};
  return {
    source: "lesson",
    lessonId: meta["lessonId"],
    durationMinutes: typeof meta["durationMinutes"] === "number" ? meta["durationMinutes"] : 60,
    timeZone: typeof meta["timeZone"] === "string" ? meta["timeZone"] : "UTC",
    reminders: Array.isArray(meta["reminders"])
      ? (meta["reminders"].filter((key) => typeof key === "string") as LiveClassReminderKey[])
      : [],
    remindersSent: {
      for: typeof sent["for"] === "string" ? sent["for"] : "",
      keys: Array.isArray(sent["keys"])
        ? (sent["keys"].filter((key) => typeof key === "string") as LiveClassReminderKey[])
        : [],
    },
  };
}

function mapRow(row: Record<string, unknown>): LessonLiveSessionRow | null {
  const metadata = readMetadata(row["metadata_json"]);
  if (!metadata) return null;
  return {
    id: String(row["id"]),
    course_id: typeof row["course_id"] === "string" ? row["course_id"] : null,
    status: String(row["status"]),
    scheduled_at: row["scheduled_at"] instanceof Date ? row["scheduled_at"] : null,
    metadata,
  };
}

export const lessonLiveSessionsRepository = {
  async findByLessonId(tx: TenantTx, lessonId: string): Promise<LessonLiveSessionRow | null> {
    const rows = await tx.$queryRaw<Array<Record<string, unknown>>>`
      select id::text, course_id::text, status, scheduled_at, metadata_json
      from live_sessions
      where metadata_json->>'source' = 'lesson'
        and metadata_json->>'lessonId' = ${lessonId}
      order by created_at
      limit 1
    `;
    return rows[0] ? mapRow(rows[0]) : null;
  },

  async insert(
    tx: TenantTx,
    args: {
      title: string;
      courseId: string;
      status: string;
      scheduledAt: Date;
      metadata: LessonLiveSessionMetadata;
    },
  ): Promise<string> {
    const id = randomUUID();
    await tx.$executeRaw`
      insert into live_sessions (id, tenant_id, title, course_id, status, scheduled_at, metadata_json, created_at, updated_at)
      values (
        ${id}::uuid,
        current_setting('app.tenant_id', true)::uuid,
        ${args.title},
        ${args.courseId}::uuid,
        ${args.status},
        ${args.scheduledAt}::timestamptz,
        ${JSON.stringify(args.metadata)}::jsonb,
        now(),
        now()
      )
    `;
    return id;
  },

  async update(
    tx: TenantTx,
    id: string,
    args: {
      title: string;
      courseId: string;
      status: string;
      scheduledAt: Date;
      metadata: LessonLiveSessionMetadata;
      resetTimes: boolean;
    },
  ): Promise<void> {
    await tx.$executeRaw`
      update live_sessions
      set title = ${args.title},
          course_id = ${args.courseId}::uuid,
          status = ${args.status},
          scheduled_at = ${args.scheduledAt}::timestamptz,
          started_at = case when ${args.resetTimes}::boolean then null else started_at end,
          ended_at = case when ${args.resetTimes}::boolean then null else ended_at end,
          metadata_json = ${JSON.stringify(args.metadata)}::jsonb,
          updated_at = now()
      where id = ${id}::uuid
    `;
  },

  /**
   * Moves lesson classes along by the clock: `scheduled` to `live` at the
   * start, to `ended` when the length has passed, and to `cancelled` when the
   * lesson was deleted. Returns how many rows changed.
   */
  async advanceStatuses(tx: TenantTx): Promise<number> {
    const cancelled = await tx.$executeRaw`
      update live_sessions ls
      set status = 'cancelled', updated_at = now()
      where ls.metadata_json->>'source' = 'lesson'
        and ls.status in ('scheduled', 'live')
        and not exists (
          select 1 from lessons l
          where l.id::text = ls.metadata_json->>'lessonId'
            and l.deleted_at is null
        )
    `;
    const ended = await tx.$executeRaw`
      update live_sessions
      set status = 'ended',
          started_at = coalesce(started_at, scheduled_at),
          ended_at = scheduled_at + make_interval(mins => coalesce((metadata_json->>'durationMinutes')::int, 60)),
          updated_at = now()
      where metadata_json->>'source' = 'lesson'
        and status in ('scheduled', 'live')
        and scheduled_at + make_interval(mins => coalesce((metadata_json->>'durationMinutes')::int, 60)) <= now()
    `;
    const started = await tx.$executeRaw`
      update live_sessions
      set status = 'live', started_at = coalesce(started_at, scheduled_at), updated_at = now()
      where metadata_json->>'source' = 'lesson'
        and status = 'scheduled'
        and scheduled_at <= now()
    `;
    return cancelled + ended + started;
  },

  /** Lesson classes starting within the next day and a bit, which may have a reminder due. */
  async lockUpcoming(tx: TenantTx, limit: number): Promise<LessonLiveSessionRow[]> {
    const rows = await tx.$queryRaw<Array<Record<string, unknown>>>`
      select id::text, course_id::text, status, scheduled_at, metadata_json
      from live_sessions
      where metadata_json->>'source' = 'lesson'
        and status = 'scheduled'
        and scheduled_at > now()
        and scheduled_at <= now() + interval '1 day 5 minutes'
        and jsonb_array_length(coalesce(metadata_json->'reminders', '[]'::jsonb)) > 0
      order by scheduled_at
      limit ${limit}
      for update skip locked
    `;
    return rows.flatMap((row) => {
      const mapped = mapRow(row);
      return mapped ? [mapped] : [];
    });
  },

  async markRemindersSent(
    tx: TenantTx,
    id: string,
    remindersSent: LessonLiveSessionMetadata["remindersSent"],
  ): Promise<void> {
    await tx.$executeRaw`
      update live_sessions
      set metadata_json = jsonb_set(metadata_json, '{remindersSent}', ${JSON.stringify(remindersSent)}::jsonb, true),
          updated_at = now()
      where id = ${id}::uuid
    `;
  },
};
