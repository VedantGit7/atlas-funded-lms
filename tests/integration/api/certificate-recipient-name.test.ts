import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { withTenantTx } from "@atlas/db";
import { updateMemberProfile } from "@atlas/membership";
import {
  getCertificate,
  issueCertificate,
  listCertificates,
} from "../../../backend/apps/api/src/server/certificates/certificate.service";
import {
  issueHeldCourseCertificates,
  maybeIssueCourseCertificate,
} from "../../../backend/apps/api/src/server/certificates/course-certificate-issuance.service";
import {
  adminCtx,
  authoringTenantTx,
  createCertificateFixture,
  learnerCtx,
  setLearnerName,
  type CertificateFixture,
} from "../../fixtures/certificate-fixture";

const describeWithDb =
  process.env["DATABASE_URL"] && process.env["PLATFORM_DATABASE_URL"] ? describe : describe.skip;

/** A published one-lesson course that gives certificates, finished by the learner. */
async function finishedCourse(fixture: CertificateFixture, certificate = true): Promise<string> {
  const courseId = randomUUID();
  const moduleId = randomUUID();
  const lessonId = randomUUID();
  await withTenantTx(authoringTenantTx(fixture), async (tx) => {
    await tx.$executeRaw`
      insert into courses (id, tenant_id, slug, title, status, metadata_json, created_by_membership_id, created_at, updated_at)
      values (${courseId}::uuid, ${fixture.tenantId}::uuid, ${`course-${courseId}`}, 'Risk Basics', 'PUBLISHED',
        ${JSON.stringify({ tags: { studioFeatures: { certificate } } })}::jsonb,
        ${fixture.instructorMembershipId}::uuid, now(), now())
    `;
    await tx.$executeRaw`
      insert into course_modules (id, tenant_id, course_id, title, position, status, created_at, updated_at)
      values (${moduleId}::uuid, ${fixture.tenantId}::uuid, ${courseId}::uuid, 'Module', 1, 'PUBLISHED', now(), now())
    `;
    await tx.$executeRaw`
      insert into lessons (id, tenant_id, module_id, slug, title, position, status, content_json, created_at, updated_at)
      values (${lessonId}::uuid, ${fixture.tenantId}::uuid, ${moduleId}::uuid, ${`lesson-${lessonId}`}, 'Lesson', 1,
        'PUBLISHED', '{"type":"text","body":"x"}'::jsonb, now(), now())
    `;
    await tx.$executeRaw`
      insert into lesson_progress (id, tenant_id, lesson_id, membership_id, status, progress_pct, completed_at, updated_at)
      values (${randomUUID()}::uuid, ${fixture.tenantId}::uuid, ${lessonId}::uuid,
        ${fixture.learnerMembershipId}::uuid, 'completed', 100, now(), now())
    `;
  });
  return courseId;
}

describeWithDb("a certificate and its learner's name", () => {
  it("waits for a name, then is issued once the learner saves one", async () => {
    const fixture = await createCertificateFixture();
    await setLearnerName(fixture, "  ");
    const courseId = await finishedCourse(fixture);
    await finishedCourse(fixture, false);
    const membershipId = fixture.learnerMembershipId;
    const ctx = { tenantId: fixture.tenantId, requestId: randomUUID() };
    const run = <T>(work: Parameters<typeof withTenantTx<T>>[1]) =>
      withTenantTx(authoringTenantTx(fixture, membershipId), work);

    const held = await run((tx) =>
      maybeIssueCourseCertificate(
        tx,
        { ...ctx, actorMembershipId: membershipId },
        { courseId, membershipId, sourceEventId: randomUUID() },
      ),
    );
    expect(held).toEqual({ status: "skipped", reason: "RECIPIENT_NAME_MISSING" });

    const learner = learnerCtx(fixture, randomUUID());
    const before = await run((tx) => listCertificates(tx, learner, { limit: 25 }));
    expect(before).toMatchObject({ data: [], recipientNameMissing: true });

    const nameEvents = () =>
      run(
        (tx) => tx.$queryRaw<Array<{ id: string }>>`
          select id::text from outbox_events
          where event_type = 'membership.name_added' and aggregate_id = ${membershipId}
        `,
      );
    await run((tx) => updateMemberProfile(tx, learner, membershipId, { bio: "Trader" }));
    expect(await nameEvents()).toHaveLength(0);
    await run((tx) => updateMemberProfile(tx, learner, membershipId, { displayName: "Asha Rao" }));
    const [event] = await nameEvents();
    expect(event).toBeDefined();

    const release = () =>
      run((tx) =>
        issueHeldCourseCertificates(tx, ctx, { membershipId, sourceEventId: event?.id ?? "" }),
      );
    expect(await release()).toMatchObject([{ status: "issued" }]);
    // Delivered twice, issued once.
    expect(await release()).toEqual([]);

    const after = await run((tx) => listCertificates(tx, learner, { limit: 25 }));
    expect(after.recipientNameMissing).toBe(false);
    expect(after.data).toMatchObject([{ recipientName: "Asha Rao", courseTitle: "Risk Basics" }]);

    // Changing a name that is already there has nothing to release.
    await run((tx) =>
      updateMemberProfile(tx, { ...learner, requestId: randomUUID() }, membershipId, {
        displayName: "Asha R. Rao",
      }),
    );
    expect(await nameEvents()).toHaveLength(1);
  });

  it("tells an admin why, and shows an older nameless certificate by email", async () => {
    const fixture = await createCertificateFixture();
    const courseId = await finishedCourse(fixture);
    const admin = adminCtx(fixture, randomUUID());
    const issue = () =>
      withTenantTx(authoringTenantTx(fixture), (tx) =>
        issueCertificate(
          tx,
          admin,
          {
            templateId: fixture.publishedTemplateId,
            recipientMembershipId: fixture.learnerMembershipId,
            source: { type: "course", id: courseId },
          },
          randomUUID(),
        ),
      );

    const issued = await issue();
    await setLearnerName(fixture, null);
    await expect(issue()).rejects.toThrow("This learner has no name on their profile");

    const detail = await withTenantTx(authoringTenantTx(fixture), async (tx) => {
      await tx.$executeRaw`
        update certificates set recipient_name = null where id = ${issued.data.id}::uuid
      `;
      return getCertificate(tx, admin, issued.data.id);
    });
    expect(detail.data.recipientLabel).toContain("@");
  });
});
