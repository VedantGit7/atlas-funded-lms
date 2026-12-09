import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { withTenantTx, type TenantTx } from "@atlas/db";
import {
  submitCourseForReview,
  updateCourse,
} from "../../../backend/apps/api/src/server/courses/course-authoring.service";
import { updateCourseBodySchema } from "../../../backend/apps/api/src/server/courses/course-authoring-schemas";
import { actOnWorkflowTransition } from "../../../backend/apps/api/src/server/workflows/workflows.service";
import {
  addSectionWithLesson,
  adminCtx,
  authoringTenantTx,
  createCourseAuthoringFixture,
  instructorCtx,
  type CourseAuthoringFixture,
} from "../../fixtures/course-authoring-fixture";

/**
 * 8 Dec batch (found in S0.3): a live course's settings, including its price,
 * were locked, so changing the price meant taking the course offline. Now
 * draft and live courses can be changed; review still locks them. A live
 * course's change re-indexes it for search.
 */
const describeWithDb =
  process.env["DATABASE_URL"] && process.env["PLATFORM_DATABASE_URL"] ? describe : describe.skip;

function asInstructor<T>(fixture: CourseAuthoringFixture, fn: (tx: TenantTx) => Promise<T>) {
  return withTenantTx(authoringTenantTx(fixture), fn);
}

async function submitted(fixture: CourseAuthoringFixture): Promise<string> {
  return asInstructor(fixture, async (tx) => {
    const instructor = instructorCtx(fixture);
    await addSectionWithLesson(tx, instructor, fixture.draftCourseId, "Basics");
    const result = await submitCourseForReview(tx, instructor, fixture.draftCourseId, {});
    return result.data.workflowTransitionId;
  });
}

async function updatedEvents(fixture: CourseAuthoringFixture): Promise<number> {
  return asInstructor(fixture, async (tx) => {
    const rows = await tx.$queryRaw<Array<{ count: bigint }>>`
      select count(*) as count from outbox_events
      where tenant_id = ${fixture.tenantId}::uuid
        and aggregate_id = ${fixture.draftCourseId}
        and event_type = 'course.updated'
    `;
    return Number(rows[0]?.count ?? 0);
  });
}

const change = (body: Record<string, unknown>) => updateCourseBodySchema.parse(body);

describeWithDb("changing a live course's settings", () => {
  it("changes a live course's title and price without unpublishing it", async () => {
    const fixture = await createCourseAuthoringFixture();

    // A draft change doesn't go to search.
    await asInstructor(fixture, (tx) =>
      updateCourse(tx, instructorCtx(fixture), fixture.draftCourseId, change({ title: "Draft" })),
    );
    expect(await updatedEvents(fixture)).toBe(0);

    const transitionId = await submitted(fixture);
    // In review: locked, with a reason.
    await expect(
      asInstructor(fixture, (tx) =>
        updateCourse(tx, instructorCtx(fixture), fixture.draftCourseId, change({ title: "No" })),
      ),
    ).rejects.toMatchObject({ status: 409, message: expect.stringContaining("in review") });

    await withTenantTx(authoringTenantTx(fixture, fixture.adminMembershipId), (tx) =>
      actOnWorkflowTransition(tx, adminCtx(fixture), transitionId, { action: "approve" }),
    );

    const live = await asInstructor(fixture, (tx) =>
      updateCourse(
        tx,
        instructorCtx(fixture, randomUUID()),
        fixture.draftCourseId,
        change({
          title: "Risk basics (2027)",
          accessTier: "PAID",
          priceCents: 49900,
          currency: "INR",
        }),
      ),
    );
    expect(live.data.status).toBe("PUBLISHED");
    expect(live.data.title).toBe("Risk basics (2027)");
    expect(live.data.priceCents).toBe(49900);
    expect(await updatedEvents(fixture)).toBe(1);
  });
});
