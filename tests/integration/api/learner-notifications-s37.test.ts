import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { withTenantTx, type TenantTx } from "@atlas/db";
import { createAndSendAnnouncement } from "../../../backend/apps/api/src/server/announcements/announcements.service";
import {
  setLessonVisibility,
  setModuleVisibility,
  unpublishCourse,
} from "../../../backend/apps/api/src/server/courses/course-visibility.service";
import {
  announceNewLessons,
  lessonsNotYetLive,
} from "../../../backend/apps/api/src/server/courses/new-lesson-notifications";
import { handleLearnerNotificationOutboxEvent } from "../../../backend/apps/api/src/server/notifications/learner-notification.worker";
import {
  createLessonEngineFixture,
  instructorCtx,
  lessonTenantTx,
  type LessonEngineFixture,
} from "../../fixtures/lesson-engine-fixture";

/**
 * QA remediation S3.7 (review 2 Stage 3.6, H17, H32): learners hear when
 * they're enrolled, when new lessons go live (once per lesson), and when
 * their work is marked; their settings are respected, and announcements are
 * never emailed.
 */

const describeWithDb =
  process.env["DATABASE_URL"] && process.env["PLATFORM_DATABASE_URL"] ? describe : describe.skip;

const asInstructor = <T>(fixture: LessonEngineFixture, run: (tx: TenantTx) => Promise<T>) =>
  withTenantTx(lessonTenantTx(fixture), run);

type Notice = { template_key: string; title: string; action_path: string };

const notices = (fixture: LessonEngineFixture, key: string) =>
  asInstructor(
    fixture,
    (tx) =>
      tx.$queryRaw<Notice[]>`
        select template_key, payload_json->'inbox'->>'title' as title,
               payload_json->'inbox'->>'actionPath' as action_path
        from notification_dispatches
        where membership_id = ${fixture.learnerMembershipId}::uuid
          and channel = 'in_app' and template_key = ${key}
        order by created_at
      `,
  );

const emails = (fixture: LessonEngineFixture, key: string) =>
  asInstructor(
    fixture,
    (tx) =>
      tx.$queryRaw<
        Array<{ payload_json: { renderedPayload: { emailSubject: string; body: string } } }>
      >`
        select payload_json from outbox_events
        where event_type = 'notification.queued'
          and payload_json->>'templateKey' = ${key}
          and payload_json->>'channel' = 'email'
          and payload_json->>'membershipId' = ${fixture.learnerMembershipId}
      `,
  );

async function enrollmentId(fixture: LessonEngineFixture) {
  const rows = await asInstructor(
    fixture,
    (tx) =>
      tx.$queryRaw<Array<{ id: string }>>`
        select id::text from enrollments
        where course_id = ${fixture.publishedCourseId}::uuid
          and membership_id = ${fixture.learnerMembershipId}::uuid
      `,
  );
  return rows[0]?.id ?? "";
}

const runEvent = (fixture: LessonEngineFixture, eventType: string, payload: unknown) =>
  handleLearnerNotificationOutboxEvent({
    id: randomUUID(),
    eventType,
    tenantId: fixture.tenantId,
    payload,
    requestId: randomUUID(),
    aggregateType: "test",
    aggregateId: randomUUID(),
  } as Parameters<typeof handleLearnerNotificationOutboxEvent>[0]);

async function optOut(
  fixture: LessonEngineFixture,
  category: string,
  settings: { enabled?: boolean; email?: boolean; inApp?: boolean },
) {
  await asInstructor(
    fixture,
    (tx) =>
      tx.$executeRaw`
        insert into member_notification_preferences (id, tenant_id, membership_id, category_key, enabled, email_enabled, in_app_enabled, created_at, updated_at)
        values (${randomUUID()}::uuid, ${fixture.tenantId}::uuid, ${fixture.learnerMembershipId}::uuid, ${category},
                ${settings.enabled ?? true}, ${settings.email ?? true}, ${settings.inApp ?? true}, now(), now())
      `,
  );
}

async function addDraftLesson(
  fixture: LessonEngineFixture,
  title: string,
  moduleId = fixture.publishedModuleId,
) {
  const id = randomUUID();
  await asInstructor(
    fixture,
    (tx) =>
      tx.$executeRaw`
        insert into lessons (id, tenant_id, module_id, slug, title, position, status, content_json, created_at, updated_at)
        values (${id}::uuid, ${fixture.tenantId}::uuid, ${moduleId}::uuid, ${`l-${id.slice(0, 8)}`}, ${title},
                ${10 + Math.floor(Math.random() * 1000)}, 'DRAFT', '{"type":"article","body":"x"}'::jsonb, now(), now())
      `,
  );
  return id;
}

describeWithDb("learner notifications (S3.7)", () => {
  it("tells a learner they're enrolled, once, in the inbox and by email", async () => {
    const fixture = await createLessonEngineFixture();
    const payload = {
      enrollmentId: await enrollmentId(fixture),
      courseId: fixture.publishedCourseId,
      membershipId: fixture.learnerMembershipId,
    };
    await runEvent(fixture, "learning.enrollment.created", payload);
    await runEvent(fixture, "learning.enrollment.created", payload);

    const inbox = await notices(fixture, "learning.enrolled");
    expect(inbox).toEqual([
      {
        template_key: "learning.enrolled",
        title: "You're enrolled in Published Course",
        action_path: `/courses/${fixture.publishedCourseId}`,
      },
    ]);
    const sent = await emails(fixture, "learning.enrolled");
    expect(sent).toHaveLength(1);
    expect(sent[0]?.payload_json.renderedPayload.emailSubject).toBe(
      "You're enrolled in Published Course",
    );
    // The test academy has no site address, so the email has no button here.
    expect(sent[0]?.payload_json.renderedPayload.body).toContain(
      "You now have access to Published Course.",
    );
  });

  it("respects the learner's settings and the academy's email switch", async () => {
    const fixture = await createLessonEngineFixture();
    await optOut(fixture, "learning.enrolled", { email: false });
    const payload = {
      enrollmentId: await enrollmentId(fixture),
      courseId: fixture.publishedCourseId,
      membershipId: fixture.learnerMembershipId,
    };
    await runEvent(fixture, "learning.enrollment.created", payload);
    expect(await notices(fixture, "learning.enrolled")).toHaveLength(1);
    expect(await emails(fixture, "learning.enrolled")).toHaveLength(0);

    // The academy switched the "Work marked" email off in System emails.
    await asInstructor(
      fixture,
      (tx) =>
        tx.$executeRaw`
          insert into notification_templates (id, tenant_id, key, channel, locale, subject, body, status, created_at, updated_at)
          values (${randomUUID()}::uuid, ${fixture.tenantId}::uuid, 'learning.work_graded', 'email', 'en',
                  'Marked: {{assessmentTitle}}', 'Score {{score}}.', 'INACTIVE', now(), now())
        `,
    );
    const assessmentId = randomUUID();
    const attemptId = randomUUID();
    await asInstructor(fixture, async (tx) => {
      await tx.$executeRaw`
        insert into assessments (id, tenant_id, slug, title, assessment_type, status, config_json, created_at, updated_at)
        values (${assessmentId}::uuid, ${fixture.tenantId}::uuid, ${`s37-${assessmentId.slice(0, 8)}`},
                'Risk assignment', 'quiz', 'PUBLISHED', '{}'::jsonb, now(), now())
      `;
      await tx.$executeRaw`
        insert into attempts (id, tenant_id, assessment_id, membership_id, status, submitted_at, graded_at, score_pct)
        values (${attemptId}::uuid, ${fixture.tenantId}::uuid, ${assessmentId}::uuid,
                ${fixture.learnerMembershipId}::uuid, 'GRADED', now(), now(), 79.6)
      `;
    });
    await runEvent(fixture, "assessment.graded", {
      attemptId,
      assessmentId,
      learnerMembershipId: fixture.learnerMembershipId,
      attemptState: "GRADED",
    });
    expect(await notices(fixture, "learning.work_graded")).toEqual([
      {
        template_key: "learning.work_graded",
        title: "Your Risk assignment has been marked",
        action_path: `/attempts/${attemptId}/result`,
      },
    ]);
    expect(await emails(fixture, "learning.work_graded")).toHaveLength(0);
  });

  it("sends nothing for an old event, so a new deploy doesn't replay history", async () => {
    const fixture = await createLessonEngineFixture();
    const payload = {
      enrollmentId: await enrollmentId(fixture),
      courseId: fixture.publishedCourseId,
      membershipId: fixture.learnerMembershipId,
    };
    const eventId = randomUUID();
    await asInstructor(
      fixture,
      (tx) =>
        tx.$executeRaw`
          insert into outbox_events (id, tenant_id, event_type, aggregate_type, aggregate_id, payload_json, occurred_at, available_at)
          values (${eventId}::uuid, ${fixture.tenantId}::uuid, 'learning.enrollment.created', 'enrollment',
                  ${payload.enrollmentId}, ${JSON.stringify(payload)}::jsonb,
                  now() - interval '2 days', now() - interval '2 days')
        `,
    );
    await handleLearnerNotificationOutboxEvent({
      id: eventId,
      eventType: "learning.enrollment.created",
      tenantId: fixture.tenantId,
      payload,
      requestId: randomUUID(),
      idempotencyKey: randomUUID(),
      attempt: 1,
    });
    expect(await notices(fixture, "learning.enrolled")).toHaveLength(0);
    expect(await emails(fixture, "learning.enrolled")).toHaveLength(0);
  });

  it("waits for the last answer to be marked, and skips courses that aren't live", async () => {
    const fixture = await createLessonEngineFixture();
    await runEvent(fixture, "assessment.graded", {
      attemptId: randomUUID(),
      assessmentId: randomUUID(),
      learnerMembershipId: fixture.learnerMembershipId,
      attemptState: "SUBMITTED",
    });
    expect(await notices(fixture, "learning.work_graded")).toHaveLength(0);

    const draftEnrollment = randomUUID();
    await asInstructor(
      fixture,
      (tx) =>
        tx.$executeRaw`
          insert into enrollments (id, tenant_id, course_id, membership_id, status, enrolled_at)
          values (${draftEnrollment}::uuid, ${fixture.tenantId}::uuid, ${fixture.draftCourseId}::uuid,
                  ${fixture.learnerMembershipId}::uuid, 'active', now())
        `,
    );
    await runEvent(fixture, "learning.enrollment.created", {
      enrollmentId: draftEnrollment,
      courseId: fixture.draftCourseId,
      membershipId: fixture.learnerMembershipId,
    });
    expect(await notices(fixture, "learning.enrolled")).toHaveLength(0);
  });

  it("announces new lessons once, however often they're hidden and shown", async () => {
    const fixture = await createLessonEngineFixture();
    const lessonId = await addDraftLesson(fixture, "Position sizing");
    await asInstructor(fixture, (tx) =>
      setLessonVisibility(tx, instructorCtx(fixture), lessonId, { visible: true }),
    );
    expect(await notices(fixture, "learning.lesson_added")).toEqual([
      {
        template_key: "learning.lesson_added",
        title: "New in Published Course",
        action_path: `/courses/${fixture.publishedCourseId}/lessons/${lessonId}`,
      },
    ]);
    const sent = await emails(fixture, "learning.lesson_added");
    expect(sent[0]?.payload_json.renderedPayload.emailSubject).toBe(
      "New in Published Course: Position sizing",
    );

    // Hidden and shown again: not news.
    await asInstructor(fixture, (tx) =>
      setLessonVisibility(tx, instructorCtx(fixture), lessonId, { visible: false }),
    );
    await asInstructor(fixture, (tx) =>
      setLessonVisibility(tx, instructorCtx(fixture), lessonId, { visible: true }),
    );
    expect(await notices(fixture, "learning.lesson_added")).toHaveLength(1);

    // A section shown with two new lessons: one notice naming both.
    const moduleId = randomUUID();
    await asInstructor(
      fixture,
      (tx) =>
        tx.$executeRaw`
          insert into course_modules (id, tenant_id, course_id, title, position, status, created_at, updated_at)
          values (${moduleId}::uuid, ${fixture.tenantId}::uuid, ${fixture.publishedCourseId}::uuid, 'Week 2', 2, 'DRAFT', now(), now())
        `,
    );
    await addDraftLesson(fixture, "Stops", moduleId);
    await addDraftLesson(fixture, "Exits", moduleId);
    await asInstructor(fixture, (tx) =>
      setModuleVisibility(tx, instructorCtx(fixture), moduleId, { visible: true }),
    );
    const all = await notices(fixture, "learning.lesson_added");
    expect(all).toHaveLength(2);
    const emailed = await emails(fixture, "learning.lesson_added");
    expect(emailed.map((row) => row.payload_json.renderedPayload.emailSubject)).toContain(
      "New in Published Course: " +
        (emailed.some((row) =>
          row.payload_json.renderedPayload.emailSubject.endsWith("Stops and Exits"),
        )
          ? "Stops and Exits"
          : "Exits and Stops"),
    );
  });

  it("doesn't re-announce a course's lessons when it's unpublished and approved again", async () => {
    const fixture = await createLessonEngineFixture();
    // The fixture's lesson was live before S3.7, so it has no mark.
    await asInstructor(fixture, (tx) =>
      unpublishCourse(tx, instructorCtx(fixture), fixture.publishedCourseId, { reason: null }),
    );
    const candidates = await asInstructor(fixture, (tx) =>
      lessonsNotYetLive(tx, { courseId: fixture.publishedCourseId }),
    );
    expect(candidates).toContain(fixture.publishedLessonId);
    // What approval does: course, sections and lessons live again.
    await asInstructor(fixture, async (tx) => {
      await tx.$executeRaw`update courses set status = 'PUBLISHED' where id = ${fixture.publishedCourseId}::uuid`;
      await tx.$executeRaw`update course_modules set status = 'PUBLISHED' where course_id = ${fixture.publishedCourseId}::uuid`;
      await tx.$executeRaw`update lessons set status = 'PUBLISHED' where id = ${fixture.publishedLessonId}::uuid`;
    });
    const announced = await asInstructor(fixture, (tx) =>
      announceNewLessons(tx, { tenantId: fixture.tenantId, requestId: randomUUID() }, candidates),
    );
    expect(announced).toBe(0);
    expect(await notices(fixture, "learning.lesson_added")).toHaveLength(0);
  });

  it("leaves announcements out for learners who turned them off", async () => {
    const fixture = await createLessonEngineFixture();
    await optOut(fixture, "learning.announcement", { inApp: false });
    const sent = await asInstructor(fixture, (tx) =>
      createAndSendAnnouncement(tx, instructorCtx(fixture), {
        title: "Holiday hours",
        message: "Support is closed on Friday.",
      }),
    );
    const delivered = await asInstructor(
      fixture,
      (tx) =>
        tx.$queryRaw<Array<{ membership_id: string }>>`
          select membership_id::text from notification_dispatches
          where template_key = 'marketing.announcement'
            and payload_json->'announcement'->>'announcementId' = ${sent.data.id}
        `,
    );
    expect(delivered.map((row) => row.membership_id)).not.toContain(fixture.learnerMembershipId);
    expect(delivered.map((row) => row.membership_id)).toContain(fixture.instructorMembershipId);
    expect(sent.data.recipientCount).toBe(delivered.length);
  });
});
