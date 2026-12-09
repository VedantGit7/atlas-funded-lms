import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { withTenantTx, type TenantTx } from "@atlas/db";
import {
  publishTenantBrandingAndTheme,
  readRuntimeBrandingProjection,
} from "@atlas/domain-branding";
import { upsertTenantBrandingDraft } from "@atlas/domain-branding/repositories/branding.repository";
import {
  updateLearnerBillingHomeCurrency,
  updateLearnerBillingPricingModel,
} from "@atlas/domain-config/services/learner-billing.service";
import {
  getGoLiveChecklist,
  setGoLiveItemSkipped,
} from "../../../backend/apps/api/src/server/admin/go-live-checklist.service";
import {
  updateTenantDefaultTimezone,
  updateTenantEmailChannel,
  updateTenantSeoSettings,
} from "../../../backend/apps/api/src/server/tenant-settings/tenant-settings.service";
import {
  createLessonEngineFixture,
  instructorCtx,
  lessonTenantTx,
  type LessonEngineFixture,
} from "../../fixtures/lesson-engine-fixture";

/**
 * QA remediation S3.8 (review 1 6.1; review 2 4.4): the go-live checklist
 * reads each setting live, so setting it turns the item done; a free academy
 * needs no gateway or invoices; items can be skipped and brought back, except
 * the one learners can't do without. The academy name and logo count once
 * they're published, and a later draft doesn't take them off the live site.
 */

const describeWithDb =
  process.env["DATABASE_URL"] && process.env["PLATFORM_DATABASE_URL"] ? describe : describe.skip;

const run = <T>(fixture: LessonEngineFixture, fn: (tx: TenantTx) => Promise<T>) =>
  withTenantTx(lessonTenantTx(fixture), fn);

const statusOf = async (fixture: LessonEngineFixture) => {
  const checklist = await run(fixture, (tx) => getGoLiveChecklist(tx));
  return {
    ...checklist.data,
    status: Object.fromEntries(checklist.data.items.map((item) => [item.key, item.status])),
    detail: Object.fromEntries(checklist.data.items.map((item) => [item.key, item.detail])),
  };
};

describeWithDb("go-live checklist (S3.8)", () => {
  it("shows what a new academy still has to set up, and turns items done as they're set", async () => {
    const fixture = await createLessonEngineFixture();
    await run(fixture, (tx) => updateTenantDefaultTimezone(tx, "UTC"));

    let checklist = await statusOf(fixture);
    expect(checklist.total).toBe(12);
    expect(checklist.status["time_zone"]).toBe("todo");
    expect(checklist.detail["time_zone"]).toMatch(/runs on UTC/);
    expect(checklist.status["email_sender"]).toBe("todo");
    expect(checklist.status["seo"]).toBe("todo");
    expect(checklist.status["payment_gateway"]).toBe("todo");
    // The fixture's live course isn't in search until the worker indexes it.
    expect(checklist.status["courses_live"]).toBe("todo");
    expect(checklist.detail["courses_live"]).toMatch(
      /1 of your 1 live course doesn't show in course search/,
    );

    await run(fixture, async (tx) => {
      await updateTenantDefaultTimezone(tx, "Asia/Kolkata");
      await updateTenantEmailChannel(tx, "transactionalEmail", {
        fromName: "Test Academy",
        fromEmail: "hello@academy.example.test",
        replyToEmail: null,
      });
      await updateTenantSeoSettings(tx, {
        metaDescription: "Learn futures trading.",
        metaKeywords: "",
        metaImageRefId: null,
      });
      await updateLearnerBillingHomeCurrency(tx, "INR");
      await tx.$executeRaw`
        insert into search_index_entries (id, tenant_id, source_context, source_type, source_id, title, updated_at)
        values (${randomUUID()}::uuid, ${fixture.tenantId}::uuid, 'courses', 'course',
                ${fixture.publishedCourseId}::uuid, 'Published Course', now())
      `;
    });
    checklist = await statusOf(fixture);
    expect(checklist.status["time_zone"]).toBe("done");
    expect(checklist.detail["time_zone"]).toBe(
      "Dates, reminders and live classes use Asia/Kolkata.",
    );
    expect(checklist.status["email_sender"]).toBe("done");
    expect(checklist.detail["email_sender"]).toBe(
      "Emails to learners come from Test Academy <hello@academy.example.test>.",
    );
    expect(checklist.status["seo"]).toBe("done");
    expect(checklist.status["home_currency"]).toBe("done");
    expect(checklist.status["courses_live"]).toBe("done");
  });

  it("counts the academy name once it's published, and keeps the live name while a draft is open", async () => {
    const fixture = await createLessonEngineFixture();
    const ctx = instructorCtx(fixture);
    await run(fixture, (tx) => upsertTenantBrandingDraft(tx, { publicName: "Ridge Academy" }));

    let checklist = await statusOf(fixture);
    expect(checklist.status["academy_details"]).toBe("todo");
    expect(checklist.detail["academy_details"]).toMatch(
      /"Ridge Academy" is saved but not published/,
    );

    await run(fixture, (tx) => publishTenantBrandingAndTheme(tx, ctx));
    checklist = await statusOf(fixture);
    expect(checklist.status["academy_details"]).toBe("done");
    expect(checklist.detail["academy_details"]).toMatch(/Learners see "Ridge Academy"/);

    // Editing again marks the working copy DRAFT; learners keep the published name.
    await run(fixture, (tx) => upsertTenantBrandingDraft(tx, { publicName: "Ridge Markets" }));
    const live = await run(fixture, (tx) => readRuntimeBrandingProjection(tx));
    expect(live.publicName).toBe("Ridge Academy");
    expect(live.brandingVersion).toBe(1);
    checklist = await statusOf(fixture);
    expect(checklist.status["academy_details"]).toBe("todo");
    expect(checklist.detail["academy_details"]).toMatch(
      /"Ridge Markets" is saved but not published/,
    );

    await run(fixture, (tx) => publishTenantBrandingAndTheme(tx, instructorCtx(fixture)));
    expect((await run(fixture, (tx) => readRuntimeBrandingProjection(tx))).publicName).toBe(
      "Ridge Markets",
    );
  });

  it("needs no gateway or invoices for a free academy", async () => {
    const fixture = await createLessonEngineFixture();
    await run(fixture, (tx) => updateLearnerBillingPricingModel(tx, "free"));
    const checklist = await statusOf(fixture);
    expect(checklist.status["pricing_model"]).toBe("done");
    expect(checklist.status["payment_gateway"]).toBe("not_needed");
    expect(checklist.status["invoice"]).toBe("not_needed");
    expect(checklist.status["home_currency"]).toBe("not_needed");
  });

  it("skips an item and brings it back, but never the live course", async () => {
    const fixture = await createLessonEngineFixture();
    const ctx = instructorCtx(fixture);
    let checklist = await run(fixture, (tx) => setGoLiveItemSkipped(tx, ctx, "seo", true));
    expect(checklist.data.items.find((item) => item.key === "seo")?.status).toBe("skipped");
    const before = checklist.data.completed;

    checklist = await run(fixture, (tx) => setGoLiveItemSkipped(tx, ctx, "seo", false));
    expect(checklist.data.items.find((item) => item.key === "seo")?.status).toBe("todo");
    expect(checklist.data.completed).toBe(before - 1);

    await expect(
      run(fixture, (tx) => setGoLiveItemSkipped(tx, ctx, "courses_live", true)),
    ).rejects.toThrow("This step can't be skipped");

    const audit = await run(
      fixture,
      (tx) =>
        tx.$queryRaw<Array<{ action: string }>>`
          select action from audit_entries where action like 'go_live.%' order by occurred_at
        `,
    );
    expect(audit.map((row) => row.action)).toEqual([
      "go_live.item_skipped",
      "go_live.item_restored",
    ]);
  });
});
