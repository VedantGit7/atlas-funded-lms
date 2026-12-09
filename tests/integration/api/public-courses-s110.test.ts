import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { withTenantTx } from "@atlas/db";
import {
  getPublicCourse,
  listPublicCourses,
} from "../../../backend/apps/api/src/server/courses/public-courses.service";
import {
  publicCourseDetailResponseSchema,
  publicCourseListQuerySchema,
  publicCourseListResponseSchema,
} from "../../../backend/apps/api/src/server/courses/public-courses.schemas";
import { createLessonEngineFixture } from "../../fixtures/lesson-engine-fixture";

/**
 * QA remediation S1.10 (review 1 M3, D7): visitors who aren't signed in can
 * browse the published courses and read a course's outline. Drafts stay
 * hidden and nothing about any learner comes back.
 */

const describeWithDb =
  process.env["DATABASE_URL"] && process.env["PLATFORM_DATABASE_URL"] ? describe : describe.skip;

function asVisitor(tenantId: string) {
  return { tenantId, requestId: `req_${randomUUID()}`, allowAnonymousTenantRead: true as const };
}

const LEARNER_FIELDS = ["enrollment", "enrolled", "progress", "progressPercent", "lastLessonId"];

describeWithDb("public course catalogue (S1.10)", () => {
  it("lists published courses only, without learner data", async () => {
    const academy = await createLessonEngineFixture();
    const result = await withTenantTx(asVisitor(academy.tenantId), (tx) =>
      listPublicCourses(tx, publicCourseListQuerySchema.parse({})),
    );

    expect(() => publicCourseListResponseSchema.parse(result)).not.toThrow();
    const ids = result.data.items.map((item) => item.id);
    expect(ids).toContain(academy.publishedCourseId);
    expect(ids).not.toContain(academy.draftCourseId);
    for (const item of result.data.items) {
      for (const field of LEARNER_FIELDS) expect(item).not.toHaveProperty(field);
    }
  });

  it("shows a published course's outline and hides drafts", async () => {
    const academy = await createLessonEngineFixture();
    const detail = await withTenantTx(asVisitor(academy.tenantId), (tx) =>
      getPublicCourse(tx, academy.tenantId, academy.publishedCourseId),
    );

    expect(() => publicCourseDetailResponseSchema.parse(detail)).not.toThrow();
    expect(detail.data.id).toBe(academy.publishedCourseId);
    const lessonIds = detail.data.modules.flatMap((module) =>
      module.lessons.map((lesson) => lesson.id),
    );
    expect(lessonIds).toContain(academy.publishedLessonId);
    for (const field of LEARNER_FIELDS) expect(detail.data).not.toHaveProperty(field);

    await expect(
      withTenantTx(asVisitor(academy.tenantId), (tx) =>
        getPublicCourse(tx, academy.tenantId, academy.draftCourseId),
      ),
    ).rejects.toMatchObject({ status: 404 });
  });
});
