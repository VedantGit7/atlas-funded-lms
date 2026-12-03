import type { TenantTx } from "@atlas/db";
import { auditWriter } from "@atlas/audit";
import { AtlasHttpError } from "@atlas/core/http/errors";
import { canEditCourseContent } from "../courses/course-state-guards";
import { lessonNotFound } from "./lessons.errors";
import {
  findLessonWithModuleAndCourse,
  resolveLessonType,
  updateLessonRecord,
} from "./lessons.repository";
import { getLessonForEditor } from "./lessons.service";
import {
  lessonLiveSessionsRepository,
  type LessonLiveSessionMetadata,
} from "./live-class-sessions.repository";
import {
  normalizeLiveClass,
  readStoredLiveClass,
  type LiveClassInput,
  type StoredLiveClass,
} from "./live-class.contract";

/**
 * Saves a live class lesson's details (QA review 1 C24, M46; review 2 H18;
 * S3.6): date, start time and time zone (required), length, meeting link,
 * recording link, instructions and reminders. The lesson's row in
 * `live_sessions` follows, so reminders and the live-class reports see the
 * new time.
 */

type ServiceCtx = { tenantId: string; actorMembershipId: string; requestId: string };

function liveClassInvalid(message: string): AtlasHttpError {
  return new AtlasHttpError({ code: "VALIDATION_ERROR", status: 400, message });
}

function notALiveLesson(): AtlasHttpError {
  return new AtlasHttpError({
    code: "VALIDATION_ERROR",
    status: 409,
    message: "This lesson isn't a live class.",
  });
}

function courseLocked(): AtlasHttpError {
  return new AtlasHttpError({
    code: "VALIDATION_ERROR",
    status: 409,
    message: "This course is in review or archived. Change the class after the review.",
  });
}

/** Keeps the lesson's `live_sessions` row in step with its class. */
export async function syncLessonLiveSession(
  tx: TenantTx,
  lesson: { id: string; title: string; courseId: string },
  live: StoredLiveClass,
): Promise<void> {
  if (!live.startsAt) return;
  const startsAt = new Date(live.startsAt);
  const existing = await lessonLiveSessionsRepository.findByLessonId(tx, lesson.id);
  const moved =
    !existing ||
    existing.scheduled_at?.getTime() !== startsAt.getTime() ||
    existing.status === "cancelled";
  const metadata: LessonLiveSessionMetadata = {
    source: "lesson",
    lessonId: lesson.id,
    durationMinutes: live.durationMinutes,
    timeZone: live.timeZone,
    reminders: live.reminders,
    remindersSent: moved ? { for: live.startsAt, keys: [] } : existing.metadata.remindersSent,
  };
  // A new time starts the class's life again; the worker moves it on from here.
  const status = moved ? "scheduled" : existing.status;
  if (existing) {
    await lessonLiveSessionsRepository.update(tx, existing.id, {
      title: lesson.title,
      courseId: lesson.courseId,
      status,
      scheduledAt: startsAt,
      metadata,
      resetTimes: moved,
    });
  } else {
    await lessonLiveSessionsRepository.insert(tx, {
      title: lesson.title,
      courseId: lesson.courseId,
      status,
      scheduledAt: startsAt,
      metadata,
    });
  }
}

export async function saveLessonLiveClass(
  tx: TenantTx,
  ctx: ServiceCtx,
  lessonId: string,
  input: LiveClassInput,
) {
  const lesson = await findLessonWithModuleAndCourse({ tx, lessonId });
  if (!lesson || lesson.tenantId !== ctx.tenantId) throw lessonNotFound();
  const type = resolveLessonType({
    contentJson: lesson.contentJson,
    videoUrl: lesson.videoUrl,
    videoProvider: lesson.videoProvider,
  });
  if (type !== "live") throw notALiveLesson();
  if (!canEditCourseContent(lesson.courseStatus)) throw courseLocked();

  const normalized = normalizeLiveClass(input);
  if (!normalized.ok) throw liveClassInvalid(normalized.message);
  const live = normalized.live;
  const stored = lesson.contentJson ?? {};
  const before = readStoredLiveClass(stored["live"], live.timeZone);

  const contentJson = { ...stored, live };
  await updateLessonRecord({
    tx,
    lessonId,
    contentJson,
    // The outline shows a live lesson's length like any other.
    durationSeconds: live.durationMinutes * 60,
  });
  await syncLessonLiveSession(
    tx,
    { id: lesson.id, title: lesson.title, courseId: lesson.courseId },
    live,
  );

  await auditWriter.write(
    tx,
    {
      tenantId: ctx.tenantId,
      actorMembershipId: ctx.actorMembershipId,
      platformPrincipalId: null,
      requestId: ctx.requestId,
    },
    {
      action: "course.lesson.updated",
      target: { type: "lesson", id: lessonId },
      before: before
        ? { startsAt: before.startsAt, durationMinutes: before.durationMinutes }
        : null,
      after: {
        startsAt: live.startsAt,
        timeZone: live.timeZone,
        durationMinutes: live.durationMinutes,
        provider: live.provider,
        hasRecording: Boolean(live.recordingUrl),
        reminders: live.reminders,
      },
      reason: null,
      metadata: { change: "live_class" },
    },
  );

  return getLessonForEditor(tx, ctx, lessonId);
}
