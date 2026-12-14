import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { withTenantTx } from "@atlas/db";
import { updateCourse } from "../../../backend/apps/api/src/server/courses/course-authoring.service";
import { updateCourseBodySchema } from "../../../backend/apps/api/src/server/courses/course-authoring-schemas";
import { findLessonWithCourseAndEnrollment } from "../../../backend/apps/api/src/server/lessons/lesson-access.repository";
import {
  createLessonComment,
  listLessonComments,
} from "../../../backend/apps/api/src/server/lessons/lesson-discussion.service";
import { getLessonForPlayer } from "../../../backend/apps/api/src/server/lessons/lessons.service";
import { mergeCourseCommentsIntoTags } from "../../../frontend/apps/web/src/features/studio/courses/course-comments-settings";
import {
  createLessonEngineFixture,
  instructorCtx,
  learnerCtx,
  lessonTenantTx,
  type LessonEngineFixture,
} from "../../fixtures/lesson-engine-fixture";

/**
 * Studio › Settings › Comments. The screen used to save a "Discussions"
 * switch that nothing read, so a course's comments could not be turned off.
 */
const describeWithDb =
  process.env["DATABASE_URL"] && process.env["PLATFORM_DATABASE_URL"] ? describe : describe.skip;

const bodyJson = {
  version: 1 as const,
  blocks: [{ type: "paragraph" as const, children: [{ type: "text" as const, text: "Hello" }] }],
};

describeWithDb("a course's comments switch", () => {
  const tx = <T>(
    fixture: LessonEngineFixture,
    fn: Parameters<typeof withTenantTx<T>>[1],
  ): Promise<T> => withTenantTx(lessonTenantTx(fixture), fn);

  const setComments = (fixture: LessonEngineFixture, enabled: boolean) =>
    tx(fixture, (client) =>
      updateCourse(
        client,
        instructorCtx(fixture),
        fixture.publishedCourseId,
        updateCourseBodySchema.parse({ tags: mergeCourseCommentsIntoTags({}, enabled) }),
      ),
    );

  const allowed = async (fixture: LessonEngineFixture) => {
    const lessonId = fixture.publishedLessonId;
    const player = await tx(fixture, (client) =>
      getLessonForPlayer(client, learnerCtx(fixture), lessonId),
    );
    const loaded = await tx(fixture, (client) =>
      findLessonWithCourseAndEnrollment({
        tx: client,
        lessonId,
        membershipId: fixture.learnerMembershipId,
      }),
    );
    return [player.data.features.allowComments, loaded?.lesson.courseCommentsEnabled];
  };

  it("is on by default, hides and refuses comments when off, and brings them back", async () => {
    const fixture = await createLessonEngineFixture();
    const lessonId = fixture.publishedLessonId;
    const list = () =>
      tx(fixture, (client) => listLessonComments(client, learnerCtx(fixture), lessonId));
    const post = () =>
      tx(fixture, (client) =>
        createLessonComment(
          client,
          { ...learnerCtx(fixture), idempotencyKey: randomUUID() },
          lessonId,
          { bodyJson },
        ),
      );

    expect(await allowed(fixture)).toEqual([true, true]);
    await post();

    await setComments(fixture, false);
    expect(await allowed(fixture)).toEqual([false, false]);
    await expect(post()).rejects.toMatchObject({ status: 403 });
    await expect(list()).rejects.toMatchObject({ status: 403 });

    await setComments(fixture, true);
    expect(await allowed(fixture)).toEqual([true, true]);
    expect((await list()).data.items).toHaveLength(1);
  });
});
