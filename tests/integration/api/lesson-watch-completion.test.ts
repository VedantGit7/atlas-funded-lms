import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { withTenantTx, type TenantTx } from "@atlas/db";
import { recordLessonProgress } from "../../../backend/apps/api/src/server/lessons/lesson-progress.service";
import {
  countOutboxLessonCompletedEvents,
  findLessonProgress,
} from "../../../backend/apps/api/src/server/lessons/lesson-progress.repository";
import { saveLessonLiveClass } from "../../../backend/apps/api/src/server/lessons/lesson-live-class.service";
import { completeAttendedLiveClasses } from "../../../backend/apps/api/src/server/lessons/live-class-attendance";
import {
  utcToWallTime,
  type LiveClassInput,
} from "../../../backend/apps/api/src/server/lessons/live-class.contract";
import type { LessonProgressBody } from "../../../backend/apps/api/src/server/lessons/lesson-schemas";
import {
  createLessonEngineFixture,
  instructorCtx,
  learnerCtx,
  lessonTenantTx,
  type LessonEngineFixture,
} from "../../fixtures/lesson-engine-fixture";

/**
 * Owner, 9 Dec 2026: video, audio and live-class lessons complete by
 * watching (the course's share, 90% unless changed) or by joining the class,
 * instead of "Mark complete".
 */

const describeWithDb =
  process.env["DATABASE_URL"] && process.env["PLATFORM_DATABASE_URL"] ? describe : describe.skip;

const asInstructor = <T>(fixture: LessonEngineFixture, run: (tx: TenantTx) => Promise<T>) =>
  withTenantTx(lessonTenantTx(fixture), run);

const asLearner = <T>(fixture: LessonEngineFixture, run: (tx: TenantTx) => Promise<T>) =>
  withTenantTx(lessonTenantTx(fixture, fixture.learnerMembershipId), run);

const asWorker = <T>(fixture: LessonEngineFixture, run: (tx: TenantTx) => Promise<T>) =>
  withTenantTx(
    { tenantId: fixture.tenantId, requestId: randomUUID(), allowAnonymousTenantRead: true },
    run,
  );

const save = (fixture: LessonEngineFixture, body: Partial<LessonProgressBody>) =>
  asLearner(fixture, (tx) =>
    recordLessonProgress(
      tx,
      learnerCtx(fixture),
      fixture.publishedLessonId,
      body as LessonProgressBody,
    ),
  );

const completions = (fixture: LessonEngineFixture) =>
  asLearner(fixture, (tx) =>
    countOutboxLessonCompletedEvents({
      tx,
      lessonId: fixture.publishedLessonId,
      membershipId: fixture.learnerMembershipId,
    }),
  );

async function makeYouTubeLesson(fixture: LessonEngineFixture) {
  await asInstructor(
    fixture,
    (tx) => tx.$executeRaw`
      update lessons
      set content_json = '{"type":"video"}'::jsonb,
          video_provider = 'youtube',
          video_url = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ'
      where id = ${fixture.publishedLessonId}::uuid
    `,
  );
}

async function setCourseCompletion(
  fixture: LessonEngineFixture,
  setting: { autoComplete: boolean; watchPercent: number },
) {
  const tags = JSON.stringify({ studioFeatures: { lessonCompletion: setting } });
  await asInstructor(
    fixture,
    (tx) => tx.$executeRaw`
      update courses
      set metadata_json = jsonb_set(coalesce(metadata_json, '{}'::jsonb), '{tags}', ${tags}::jsonb)
      where id = ${fixture.publishedCourseId}::uuid
    `,
  );
}

function liveStartingIn(minutes: number, recordingUrl: string | null = null): LiveClassInput {
  const start = new Date(Math.ceil(Date.now() / 60_000) * 60_000 + minutes * 60_000);
  const wall = utcToWallTime(start, "UTC");
  return {
    date: wall.date,
    time: wall.time,
    timeZone: "UTC",
    durationMinutes: 60,
    meetingUrl: "https://meet.google.com/abc-defg-hij",
    recordingUrl,
    instructions: null,
    reminders: [],
  };
}

async function makeLive(fixture: LessonEngineFixture, input: LiveClassInput) {
  await asInstructor(
    fixture,
    (tx) =>
      tx.$executeRaw`update lessons set content_json = '{"type":"live"}'::jsonb where id = ${fixture.publishedLessonId}::uuid`,
  );
  await asInstructor(fixture, (tx) =>
    saveLessonLiveClass(tx, instructorCtx(fixture), fixture.publishedLessonId, input),
  );
}

/** Moves the class `minutes` into the past, as time passing would. */
async function moveClassStart(fixture: LessonEngineFixture, minutesAgo: number) {
  const startsAt = new Date(Date.now() - minutesAgo * 60_000).toISOString();
  await asInstructor(
    fixture,
    (tx) => tx.$executeRaw`
      update lessons
      set content_json = jsonb_set(content_json, '{live,startsAt}', to_jsonb(${startsAt}::text))
      where id = ${fixture.publishedLessonId}::uuid
    `,
  );
}

describeWithDb("lesson completion by watching (owner, 9 Dec 2026)", () => {
  it("completes a YouTube lesson at 90% of the seconds played, once", async () => {
    const fixture = await createLessonEngineFixture();
    await makeYouTubeLesson(fixture);

    const started = await save(fixture, {
      watched: [[0, 50]],
      mediaDurationSeconds: 100,
      positionSeconds: 50,
    });
    expect(started.data.status).toBe("in_progress");
    expect(started.data.progressPct).toBe(50);
    expect(started.data.positionSeconds).toBe(50);
    expect(started.data.media).toMatchObject({
      rule: "watch",
      requiredPct: 90,
      watchedPct: 50,
      durationSeconds: 100,
    });

    // The same stretch twice counts once.
    const replayed = await save(fixture, { watched: [[10, 50]], positionSeconds: 50 });
    expect(replayed.data.media?.watchedPct).toBe(50);

    // "Mark complete" is refused until enough is watched.
    await expect(save(fixture, { completed: true })).rejects.toMatchObject({ status: 409 });

    const done = await save(fixture, { watched: [[50, 91]], positionSeconds: 91 });
    expect(done.data.status).toBe("completed");
    expect(done.data.progressPct).toBe(100);
    expect(await completions(fixture)).toBe(1);

    // Watching more afterwards keeps it complete and publishes nothing new.
    await save(fixture, { watched: [[91, 100]], positionSeconds: 100 });
    expect(await completions(fixture)).toBe(1);
  });

  it("keeps Mark complete while the player hasn't reported the length", async () => {
    const fixture = await createLessonEngineFixture();
    await makeYouTubeLesson(fixture);
    const opened = await save(fixture, { positionSeconds: 0, completed: false });
    expect(opened.data.media).toMatchObject({ rule: "watch", durationSeconds: null });
    const done = await save(fixture, { completed: true });
    expect(done.data.status).toBe("completed");
  });

  it("follows the course's share, and keeps Mark complete when the course turns it off", async () => {
    const lower = await createLessonEngineFixture();
    await makeYouTubeLesson(lower);
    await setCourseCompletion(lower, { autoComplete: true, watchPercent: 60 });
    const done = await save(lower, { watched: [[0, 61]], mediaDurationSeconds: 100 });
    expect(done.data.status).toBe("completed");
    expect(done.data.media?.requiredPct).toBe(60);

    const off = await createLessonEngineFixture();
    await makeYouTubeLesson(off);
    await setCourseCompletion(off, { autoComplete: false, watchPercent: 90 });
    const watched = await save(off, { watched: [[0, 99]], mediaDurationSeconds: 100 });
    expect(watched.data.status).toBe("in_progress");
    expect(watched.data.media).toBeNull();
    const marked = await save(off, { completed: true });
    expect(marked.data.status).toBe("completed");
  });

  it("leaves other lessons on Mark complete and ignores watch reports for them", async () => {
    const fixture = await createLessonEngineFixture();
    const saved = await save(fixture, { watched: [[0, 600]], mediaDurationSeconds: 600 });
    expect(saved.data.status).toBe("in_progress");
    expect(saved.data.media).toBeNull();
    const row = await asLearner(fixture, (tx) =>
      findLessonProgress({
        tx,
        lessonId: fixture.publishedLessonId,
        membershipId: fixture.learnerMembershipId,
      }),
    );
    expect(row?.mediaProgress).toBeNull();
  });

  it("completes a live class the learner joined once it ends, through the worker", async () => {
    const fixture = await createLessonEngineFixture();
    await makeLive(fixture, liveStartingIn(-5));

    // Joining while the class is on counts; the tick waits for the end.
    const live = await save(fixture, { joinedLive: true });
    expect(live.data.media?.rule).toBe("live");
    expect(live.data.media?.joinedLiveAt).not.toBeNull();
    expect(live.data.status).toBe("in_progress");
    await expect(save(fixture, { completed: true })).rejects.toMatchObject({ status: 409 });

    // Still on: the worker leaves it.
    expect(
      await asWorker(fixture, (tx) =>
        completeAttendedLiveClasses(tx, { tenantId: fixture.tenantId, requestId: randomUUID() }),
      ),
    ).toBe(0);

    await moveClassStart(fixture, 120);
    expect(
      await asWorker(fixture, (tx) =>
        completeAttendedLiveClasses(tx, { tenantId: fixture.tenantId, requestId: randomUUID() }),
      ),
    ).toBe(1);
    expect(await completions(fixture)).toBe(1);
    // Already complete: nothing more to do.
    expect(
      await asWorker(fixture, (tx) =>
        completeAttendedLiveClasses(tx, { tenantId: fixture.tenantId, requestId: randomUUID() }),
      ),
    ).toBe(0);
  });

  it("ignores a join outside the class and lets a learner who missed it watch the recording", async () => {
    const fixture = await createLessonEngineFixture();
    await makeLive(fixture, liveStartingIn(120, "https://www.youtube.com/watch?v=aqz-KE-bpKQ"));
    const early = await save(fixture, { joinedLive: true });
    expect(early.data.media?.joinedLiveAt).toBeNull();

    await moveClassStart(fixture, 180);
    const late = await save(fixture, { joinedLive: true });
    expect(late.data.media?.joinedLiveAt).toBeNull();

    await save(fixture, { watched: [[0, 30]], mediaDurationSeconds: 100 });
    await expect(save(fixture, { completed: true })).rejects.toMatchObject({ status: 409 });
    const done = await save(fixture, { watched: [[30, 95]] });
    expect(done.data.status).toBe("completed");
  });

  it("keeps Mark complete after a class with no recording to follow", async () => {
    const fixture = await createLessonEngineFixture();
    await makeLive(fixture, liveStartingIn(-5, "https://drive.google.com/file/d/abc/view"));
    await moveClassStart(fixture, 180);
    const done = await save(fixture, { completed: true });
    expect(done.data.status).toBe("completed");
  });
});
