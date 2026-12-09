import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * QA S2.1 (review 1 C13, M10, M37, M42, M44 and internal review 7.6; review 2
 * H4, 4.3.6): menus, dashboards and settings leave out what the academy has
 * switched off or not set up yet.
 */

const { mockServerGet } = vi.hoisted(() => ({ mockServerGet: vi.fn() }));

vi.mock("../../../frontend/apps/web/src/lib/server-api", async () => {
  const errors = await import("../../../frontend/apps/web/src/lib/api/errors");
  return { serverApi: { get: mockServerGet }, ServerApiError: errors.ServerApiError };
});

const { ServerApiError } = await import("../../../frontend/apps/web/src/lib/api/errors");
const { loadEmptyLearnerSections } =
  await import("../../../frontend/apps/web/src/lib/server/learner-navigation-projection");
const { loadHiddenAccountTabs } =
  await import("../../../frontend/apps/web/src/lib/server/account-settings-tabs");
const { visibleSettingsTabs } =
  await import("../../../frontend/apps/web/src/features/account-settings/account-settings-shared");
const { ADMIN_PRIMARY_NAV, filterAdminNavigation } =
  await import("../../../frontend/apps/web/src/features/admin/admin-navigation");
const { ADMIN_SETTINGS_SECTIONS, filterAdminSettingsSections, flattenAdminSettingsItems } =
  await import("../../../frontend/apps/web/src/features/admin/settings/admin-settings-catalog");
const { filterCourseSettingsGroups, findCourseSettingsCard } =
  await import("../../../frontend/apps/web/src/features/studio/courses/course-settings-metadata");

type Responses = Record<string, unknown>;

function respondWith(responses: Responses) {
  mockServerGet.mockImplementation((path: string) => {
    const match = Object.keys(responses).find((prefix) => path.startsWith(prefix));
    const value = match ? responses[match] : undefined;
    if (value instanceof Error) return Promise.reject(value);
    if (value === undefined) return Promise.reject(new Error(`unexpected ${path}`));
    return Promise.resolve({ data: value });
  });
}

function refused(status = 403, code = "FORBIDDEN") {
  return new ServerApiError(code, status, "req_test", "refused");
}

beforeEach(() => {
  mockServerGet.mockReset();
});

describe("learner menu sections with nothing in them (M42)", () => {
  it("leaves out learning paths, resources, diagnostics and readiness until they have content", async () => {
    respondWith({
      "/api/v1/learning-paths": { items: [] },
      "/api/v1/me/resources": { items: [] },
      "/api/v1/me/diagnostics": { items: [] },
      "/api/v1/me/competency": { composites: [] },
    });
    expect([...(await loadEmptyLearnerSections())].sort()).toEqual([
      "/diagnostic/me",
      "/readiness",
      "/resources",
      "/roadmap",
    ]);
  });

  it("keeps sections that have something, and sections whose check failed for another reason", async () => {
    respondWith({
      "/api/v1/learning-paths": { items: [{ id: "path" }] },
      "/api/v1/me/resources": new Error("network"),
      "/api/v1/me/diagnostics": refused(),
      "/api/v1/me/competency": { composites: [{ compositeKey: "overall" }] },
    });
    expect([...(await loadEmptyLearnerSections())]).toEqual(["/diagnostic/me"]);
  });
});

describe("account settings tabs for programs that are off (M37)", () => {
  it("hides Wallet, Invite & Earn and Affiliate while off, and Subscription while plans are parked", async () => {
    respondWith({
      "/api/v1/me/wallet": { enabled: false },
      "/api/v1/me/referral": { enabled: true },
      "/api/v1/me/affiliate": refused(),
    });
    const hidden = await loadHiddenAccountTabs();
    expect(hidden.sort()).toEqual([
      "/profile/affiliate",
      "/profile/subscription",
      "/profile/wallet",
    ]);
    const shown = visibleSettingsTabs(hidden).map((tab) => tab.href);
    expect(shown).toContain("/profile/referral");
    expect(shown).toContain("/profile");
    expect(shown).not.toContain("/profile/wallet");
  });
});

describe("admin menu, settings and course settings", () => {
  const capabilities = {
    enabledEntitlements: new Set<string>(),
    canAccessWorkflowReview: true,
    canAccessStudio: true,
    canAccessModeration: true,
    canAccessAppealsReview: true,
  };

  it("shows Insights only when the plan includes analytics (C13)", () => {
    const hrefs = (enabled: string[]) =>
      filterAdminNavigation(ADMIN_PRIMARY_NAV, {
        ...capabilities,
        enabledEntitlements: new Set(enabled),
      }).map((item) => item.href);
    expect(hrefs([])).not.toContain("/admin/insights");
    expect(hrefs(["analytics.dashboard.view"])).toContain("/admin/insights");
  });

  it("leaves Device Monitor off the settings list while there is no mobile app", () => {
    const ids = flattenAdminSettingsItems(
      filterAdminSettingsSections(ADMIN_SETTINGS_SECTIONS, {
        ...capabilities,
        marketingEmailEnabled: true,
      }),
    ).map((item) => item.id);
    expect(ids).not.toContain("device-monitor");
    expect(ids).toContain("admin-otp");
  });

  it("leaves Android and iOS pricing off the course settings list, searched or not", () => {
    const ids = (query: string) =>
      filterCourseSettingsGroups(query).flatMap((group) => group.cards.map((card) => card.id));
    expect(ids("")).not.toContain("android-pricing");
    expect(ids("")).not.toContain("ios-pricing");
    expect(ids("")).toContain("pricing-plans");
    expect(ids("pricing")).toEqual(["pricing-plans"]);
    // The page still opens from an old link.
    expect(findCourseSettingsCard("ios-pricing")?.title).toBe("iOS Pricing");
  });
});
