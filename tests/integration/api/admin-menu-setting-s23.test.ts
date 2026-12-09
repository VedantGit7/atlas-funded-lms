import { describe, expect, it } from "vitest";
import { withTenantTx, type TenantTx } from "@atlas/db";
import {
  readTenantAdminMenu,
  readTenantFastCheckout,
  updateTenantAdminMenu,
  updateTenantFastCheckout,
} from "../../../backend/apps/api/src/server/tenant-settings/tenant-settings.service";
import {
  createLessonEngineFixture,
  lessonTenantTx,
  type LessonEngineFixture,
} from "../../fixtures/lesson-engine-fixture";

/**
 * QA remediation S2.3 (decision D13): each academy chooses the simple admin
 * menu (the default) or the full previous menu, and can switch back.
 */

const describeWithDb =
  process.env["DATABASE_URL"] && process.env["PLATFORM_DATABASE_URL"] ? describe : describe.skip;

const run = <T>(fixture: LessonEngineFixture, fn: (tx: TenantTx) => Promise<T>) =>
  withTenantTx(lessonTenantTx(fixture), fn);

describeWithDb("admin menu setting (S2.3)", () => {
  it("defaults to simple, switches to full and back, per academy", async () => {
    const academy = await createLessonEngineFixture();
    const other = await createLessonEngineFixture();

    expect(await run(academy, (tx) => readTenantAdminMenu(tx))).toEqual({ layout: "simple" });

    await run(academy, (tx) => updateTenantFastCheckout(tx, true));
    await run(academy, (tx) => updateTenantAdminMenu(tx, "full"));
    expect(await run(academy, (tx) => readTenantAdminMenu(tx))).toEqual({ layout: "full" });
    // Other settings in the same record are kept.
    expect(await run(academy, (tx) => readTenantFastCheckout(tx))).toEqual({ enabled: true });
    // Another academy is not affected.
    expect(await run(other, (tx) => readTenantAdminMenu(tx))).toEqual({ layout: "simple" });

    await run(academy, (tx) => updateTenantAdminMenu(tx, "simple"));
    expect(await run(academy, (tx) => readTenantAdminMenu(tx))).toEqual({ layout: "simple" });
  });
});
