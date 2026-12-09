import { describe, expect, it } from "vitest";
import { withTenantTx, type TenantTx } from "@atlas/db";
import { DEFAULT_TENANT_WORKFLOW_DEFINITIONS } from "../../../backend/packages/db/src/seed/tenant-workflow-definitions";
import { submitCourseForReview } from "../../../backend/apps/api/src/server/courses/course-authoring.service";
import {
  getCoursePublishSettings,
  reviewRequiredBeforePublishing,
  updateCoursePublishSettings,
} from "../../../backend/apps/api/src/server/courses/course-publish-settings";
import { getPublishedCourseModules } from "../../../backend/apps/api/src/server/courses/courses.service";
import { listReviewQueue } from "../../../backend/apps/api/src/server/workflows/workflows.service";
import { workflowListQuerySchema } from "../../../backend/apps/api/src/server/workflows/workflow-schemas";
import {
  addSectionWithLesson,
  adminCtx,
  authoringTenantTx,
  createCourseAuthoringFixture,
  instructorCtx,
  learnerCtx,
  type CourseAuthoringFixture,
} from "../../fixtures/course-authoring-fixture";

/**
 * QA S2.2 against Postgres (review 1 M27, owner decision D11): an academy
 * doesn't review courses before they go live unless it turns review on, so
 * Publish puts the course live; with review on, Publish sends it to the queue,
 * where the submitter shows by name.
 */
const describeWithDb =
  process.env["DATABASE_URL"] && process.env["PLATFORM_DATABASE_URL"] ? describe : describe.skip;

function asAdmin<T>(fixture: CourseAuthoringFixture, fn: (tx: TenantTx) => Promise<T>) {
  return withTenantTx(authoringTenantTx(fixture, fixture.adminMembershipId), fn);
}

function asInstructor<T>(fixture: CourseAuthoringFixture, fn: (tx: TenantTx) => Promise<T>) {
  return withTenantTx(authoringTenantTx(fixture), fn);
}

async function courseStatus(fixture: CourseAuthoringFixture) {
  const rows = await asAdmin(
    fixture,
    (tx) =>
      tx.$queryRaw<Array<{ status: string }>>`
      select status::text from courses where id = ${fixture.draftCourseId}::uuid
    `,
  );
  return rows[0]?.status;
}

describe("review before publishing defaults (D11)", () => {
  it("is off for a new academy", () => {
    const coursePublish = DEFAULT_TENANT_WORKFLOW_DEFINITIONS.find(
      (definition) => definition.key === "course.publish",
    );
    expect(coursePublish).toBeDefined();
    expect(reviewRequiredBeforePublishing(coursePublish?.definitionJson)).toBe(false);
    expect(reviewRequiredBeforePublishing({ requireReview: true })).toBe(true);
    expect(reviewRequiredBeforePublishing(null)).toBe(false);
  });
});

describeWithDb("publishing a course (S2.2)", () => {
  it("puts the course and its lessons live straight away when review is off", async () => {
    const fixture = await createCourseAuthoringFixture();
    await asAdmin(fixture, (tx) =>
      updateCoursePublishSettings(tx, adminCtx(fixture), { reviewBeforePublishing: false }),
    );
    expect((await asInstructor(fixture, (tx) => getCoursePublishSettings(tx))).data).toEqual({
      reviewBeforePublishing: false,
    });

    const published = await asInstructor(fixture, async (tx) => {
      await addSectionWithLesson(tx, instructorCtx(fixture), fixture.draftCourseId, "Basics");
      return submitCourseForReview(tx, instructorCtx(fixture), fixture.draftCourseId, {});
    });

    expect(published.data.status).toBe("PUBLISHED");
    expect(await courseStatus(fixture)).toBe("PUBLISHED");

    // Learners see the section and its lesson: approval published them too.
    const modules = await withTenantTx(
      authoringTenantTx(fixture, fixture.learnerMembershipId),
      (tx) => getPublishedCourseModules(tx, learnerCtx(fixture), fixture.draftCourseId),
    );
    expect(modules.data.items.map((item) => [item.title, item.lessonCount])).toEqual([
      ["Basics", 1],
    ]);

    // Its history reads submit, then approve, in that order.
    const steps = await asAdmin(
      fixture,
      (tx) =>
        tx.$queryRaw<Array<{ action: string | null }>>`
        select metadata_json->>'action' as action
        from workflow_transitions
        where target_id = ${fixture.draftCourseId}::uuid
        order by occurred_at desc
      `,
    );
    expect(steps.map((step) => step.action)).toEqual(["approve", "submit"]);

    // Nothing waits in the review queue.
    const queue = await asAdmin(fixture, (tx) =>
      listReviewQueue(tx, adminCtx(fixture), workflowListQuerySchema.parse({})),
    );
    expect(queue.data.filter((item) => item.target.id === fixture.draftCourseId)).toEqual([]);
  });

  it("sends the course to the queue, showing who sent it, when review is on", async () => {
    const fixture = await createCourseAuthoringFixture();
    await asAdmin(fixture, (tx) =>
      updateCoursePublishSettings(tx, adminCtx(fixture), { reviewBeforePublishing: true }),
    );

    const submitted = await asInstructor(fixture, async (tx) => {
      await addSectionWithLesson(tx, instructorCtx(fixture), fixture.draftCourseId, "Basics");
      return submitCourseForReview(tx, instructorCtx(fixture), fixture.draftCourseId, {});
    });
    expect(submitted.data.status).toBe("REVIEW");
    expect(await courseStatus(fixture)).toBe("REVIEW");

    const expectedName = await asAdmin(fixture, async (tx) => {
      const rows = await tx.$queryRaw<Array<{ name: string | null }>>`
        select coalesce(nullif(trim(mp.display_name), ''), ap.email) as name
        from memberships m
        left join member_profiles mp on mp.membership_id = m.id
        left join auth_principals ap on ap.id = m.auth_principal_id
        where m.id = ${fixture.instructorMembershipId}::uuid
      `;
      return rows[0]?.name ?? null;
    });
    const queue = await asAdmin(fixture, (tx) =>
      listReviewQueue(tx, adminCtx(fixture), workflowListQuerySchema.parse({})),
    );
    const item = queue.data.find((entry) => entry.target.id === fixture.draftCourseId);
    expect(item).toMatchObject({
      submittedByMembershipId: fixture.instructorMembershipId,
      submittedByName: expectedName,
    });
  });

  it("remembers the setting each way", async () => {
    const fixture = await createCourseAuthoringFixture();
    const turnedOff = await asAdmin(fixture, (tx) =>
      updateCoursePublishSettings(tx, adminCtx(fixture), { reviewBeforePublishing: false }),
    );
    expect(turnedOff.data.reviewBeforePublishing).toBe(false);
    const turnedOn = await asAdmin(fixture, (tx) =>
      updateCoursePublishSettings(tx, adminCtx(fixture), { reviewBeforePublishing: true }),
    );
    expect(turnedOn.data.reviewBeforePublishing).toBe(true);
    expect((await asAdmin(fixture, (tx) => getCoursePublishSettings(tx))).data).toEqual({
      reviewBeforePublishing: true,
    });
  });
});
