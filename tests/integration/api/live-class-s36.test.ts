import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { withTenantTx, type TenantTx } from "@atlas/db";
import { updateLesson } from "../../../backend/apps/api/src/server/lessons/lessons.service";
import { saveLessonLiveClass } from "../../../backend/apps/api/src/server/lessons/lesson-live-class.service";
import { queueDueLiveClassReminders } from "../../../backend/apps/api/src/server/lessons/live-class-reminders";
import {
  utcToWallTime,
  type LiveClassInput,
} from "../../../backend/apps/api/src/server/lessons/live-class.contract";
import { studioLessonDetailResponseSchema } from "../../../backend/apps/api/src/server/lessons/lesson-schemas";
import {
  createLessonEngineFixture,
  instructorCtx,
  lessonTenantTx,
  type LessonEngineFixture,
} from "../../fixtures/lesson-engine-fixture";

/**
 * QA remediation S3.6 (review 1 C24, M46; review 2 H18): a live class lesson
 * is saved with a date, time, zone and length through its own route; its
 * `live_sessions` row follows it; the worker moves the class along and sends
 * the chosen reminders to enrolled learners, once each.
 */

const describeWithDb =
  process.env["DATABASE_URL"] && process.env["PLATFORM_DATABASE_URL"] ? describe : describe.skip;

const asInstructor = <T>(fixture: LessonEngineFixture, run: (tx: TenantTx) => Promise<T>) =>
  withTenantTx(lessonTenantTx(fixture), run);

/** As the worker's sweep runs it. */
const asWorker = <T>(fixture: LessonEngineFixture, run: (tx: TenantTx) => Promise<T>) =>
  withTenantTx(
    { tenantId: fixture.tenantId, requestId: randomUUID(), allowAnonymousTenantRead: true },
    run,
  );

async function makeLive(fixture: LessonEngineFixture, lessonId = fixture.publishedLessonId) {
  await asInstructor(
    fixture,
    (tx) =>
      tx.$executeRaw`update lessons set content_json = '{"type":"live"}'::jsonb where id = ${lessonId}::uuid`,
  );
}

/** A class starting `minutes` from now, in UTC, whole minutes. */
function startingIn(minutes: number, overrides: Partial<LiveClassInput> = {}): LiveClassInput {
  const start = new Date(Math.ceil(Date.now() / 60_000) * 60_000 + minutes * 60_000);
  const wall = utcToWallTime(start, "UTC");
  return {
    date: wall.date,
    time: wall.time,
    timeZone: "UTC",
    durationMinutes: 60,
    meetingUrl: "https://meet.google.com/abc-defg-hij",
    recordingUrl: null,
    instructions: null,
    reminders: ["1d", "1h"],
    ...overrides,
  };
}

const save = (
  fixture: LessonEngineFixture,
  input: LiveClassInput,
  lessonId = fixture.publishedLessonId,
) =>
  asInstructor(fixture, (tx) => saveLessonLiveClass(tx, instructorCtx(fixture), lessonId, input));

type SessionRow = {
  id: string;
  status: string;
  scheduled_at: Date;
  metadata_json: { lessonId: string; remindersSent: { for: string; keys: string[] } };
};

const sessionOf = async (fixture: LessonEngineFixture) =>
  (
    await asInstructor(
      fixture,
      (tx) =>
        tx.$queryRaw<SessionRow[]>`
        select id::text, status, scheduled_at, metadata_json from live_sessions
        where metadata_json->>'lessonId' = ${fixture.publishedLessonId}
      `,
    )
  )[0];

const inbox = (fixture: LessonEngineFixture) =>
  asInstructor(
    fixture,
    (tx) =>
      tx.$queryRaw<
        Array<{
          membership_id: string;
          payload_json: { inbox: { title: string; actionPath: string } };
        }>
      >`
        select membership_id::text, payload_json from notification_dispatches
        where template_key = 'live_class.reminder'
      `,
  );

const emails = (fixture: LessonEngineFixture) =>
  asInstructor(
    fixture,
    (tx) =>
      tx.$queryRaw<Array<{ payload_json: { to: string; subject: string; reminder: string } }>>`
        select payload_json from outbox_events
        where event_type = 'lessons.live_class_email_requested'
          and aggregate_id::text = ${fixture.publishedLessonId}
      `,
  );

describeWithDb("live class lessons (S3.6)", () => {
  it("can't be saved without a time, and saves an exact start, length and zone", async () => {
    const fixture = await createLessonEngineFixture();
    await makeLive(fixture);

    await expect(save(fixture, startingIn(60, { date: "" }))).rejects.toThrow(
      "Choose the date of the class.",
    );
    await expect(save(fixture, startingIn(60, { meetingUrl: "zoom.us/j/1" }))).rejects.toThrow(
      /https:\/\//,
    );

    const saved = studioLessonDetailResponseSchema.parse(
      await save(fixture, {
        date: "2026-12-10",
        time: "18:30",
        timeZone: "Asia/Kolkata",
        durationMinutes: 90,
        meetingUrl: "https://zoom.us/j/9",
        recordingUrl: null,
        instructions: "Bring a chart",
        reminders: ["1h"],
      }),
    );
    expect(saved.data.durationSeconds).toBe(5400);
    expect((saved.data.content as { live: unknown }).live).toEqual({
      startsAt: "2026-12-10T13:00:00.000Z",
      timeZone: "Asia/Kolkata",
      durationMinutes: 90,
      meetingUrl: "https://zoom.us/j/9",
      provider: "zoom",
      recordingUrl: null,
      instructions: "Bring a chart",
      reminders: ["1h"],
    });

    const session = await sessionOf(fixture);
    expect(session?.scheduled_at.toISOString()).toBe("2026-12-10T13:00:00.000Z");
    expect(session?.metadata_json).toMatchObject({
      source: "lesson",
      durationMinutes: 90,
      reminders: ["1h"],
    });
  });

  it("keeps live details out of the general lesson save, and refuses other lesson types", async () => {
    const fixture = await createLessonEngineFixture();
    await expect(
      asInstructor(fixture, (tx) =>
        updateLesson(tx, instructorCtx(fixture), fixture.publishedLessonId, {
          content: { live: { scheduledAt: null } },
        }),
      ),
    ).rejects.toThrow("Save a live class's date, time and links with the live class form.");
    await expect(save(fixture, startingIn(60))).rejects.toThrow("This lesson isn't a live class.");
  });

  it("reminds enrolled learners once, in the inbox and by email, and moves the class along", async () => {
    const fixture = await createLessonEngineFixture();
    await makeLive(fixture);
    await save(fixture, startingIn(30));

    // Both reminders are due; only the nearest ("1 hour before") goes out.
    expect(
      await asWorker(fixture, (tx) =>
        queueDueLiveClassReminders(tx, { tenantId: fixture.tenantId, requestId: randomUUID() }),
      ),
    ).toBe(1);
    const notices = await inbox(fixture);
    expect(notices).toHaveLength(1);
    expect(notices[0]?.membership_id).toBe(fixture.learnerMembershipId);
    expect(notices[0]?.payload_json.inbox.title).toMatch(
      /^Live class in \d+ minutes: Published Lesson$/,
    );
    expect(notices[0]?.payload_json.inbox.actionPath).toBe(
      `/courses/${fixture.publishedCourseId}/lessons/${fixture.publishedLessonId}`,
    );
    const sent = await emails(fixture);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.payload_json).toMatchObject({
      reminder: "1h",
      to: expect.stringContaining("@example.test"),
    });
    expect((await sessionOf(fixture))?.metadata_json.remindersSent.keys.sort()).toEqual([
      "1d",
      "1h",
    ]);

    // A second sweep sends nothing more.
    expect(
      await asWorker(fixture, (tx) =>
        queueDueLiveClassReminders(tx, { tenantId: fixture.tenantId, requestId: randomUUID() }),
      ),
    ).toBe(0);
    expect(await inbox(fixture)).toHaveLength(1);

    // Moved to another time: its reminders start again.
    await save(fixture, startingIn(45));
    expect((await sessionOf(fixture))?.metadata_json.remindersSent.keys).toEqual([]);
    expect(
      await asWorker(fixture, (tx) =>
        queueDueLiveClassReminders(tx, { tenantId: fixture.tenantId, requestId: randomUUID() }),
      ),
    ).toBe(1);
    expect(await inbox(fixture)).toHaveLength(2);

    // Under way, then over.
    await save(fixture, startingIn(-10));
    await asWorker(fixture, (tx) =>
      queueDueLiveClassReminders(tx, { tenantId: fixture.tenantId, requestId: randomUUID() }),
    );
    expect((await sessionOf(fixture))?.status).toBe("live");
    await save(fixture, startingIn(-120));
    await asWorker(fixture, (tx) =>
      queueDueLiveClassReminders(tx, { tenantId: fixture.tenantId, requestId: randomUUID() }),
    );
    expect((await sessionOf(fixture))?.status).toBe("ended");
  });

  it("respects a learner's settings and sends nothing for a hidden lesson", async () => {
    const fixture = await createLessonEngineFixture();
    await makeLive(fixture);
    await asInstructor(
      fixture,
      (tx) =>
        tx.$executeRaw`
        insert into member_notification_preferences (id, tenant_id, membership_id, category_key, enabled, email_enabled, in_app_enabled, created_at, updated_at)
        values (${randomUUID()}::uuid, ${fixture.tenantId}::uuid, ${fixture.learnerMembershipId}::uuid, 'live_class.reminder', true, false, true, now(), now())
      `,
    );
    await save(fixture, startingIn(30));
    await asWorker(fixture, (tx) =>
      queueDueLiveClassReminders(tx, { tenantId: fixture.tenantId, requestId: randomUUID() }),
    );
    expect(await inbox(fixture)).toHaveLength(1);
    expect(await emails(fixture)).toHaveLength(0);

    // Hidden from learners: no reminder, and it isn't tried again.
    await asInstructor(
      fixture,
      (tx) =>
        tx.$executeRaw`update lessons set status = 'DRAFT' where id = ${fixture.publishedLessonId}::uuid`,
    );
    await save(fixture, startingIn(40));
    expect(
      await asWorker(fixture, (tx) =>
        queueDueLiveClassReminders(tx, { tenantId: fixture.tenantId, requestId: randomUUID() }),
      ),
    ).toBe(0);
    expect(await inbox(fixture)).toHaveLength(1);
    expect((await sessionOf(fixture))?.metadata_json.remindersSent.keys.sort()).toEqual([
      "1d",
      "1h",
    ]);
  });
});
