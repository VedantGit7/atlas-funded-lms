import { afterEach, describe, expect, it } from "vitest";
import {
  ADMIN_PRIMARY_NAV,
  filterAdminNavigation,
  type AdminNavigationCapabilities,
} from "../../../frontend/apps/web/src/features/admin/admin-navigation";
import { groupAdminNavigation } from "../../../frontend/apps/web/src/components/shells/admin/admin-nav-groups";
import {
  ADMIN_SETTINGS_SECTIONS,
  filterAdminSettingsSections,
  flattenAdminSettingsItems,
} from "../../../frontend/apps/web/src/features/admin/settings/admin-settings-catalog";
import { isDeveloperEmail } from "../../../frontend/apps/web/src/lib/server/developer-access";

/**
 * QA remediation S2.3 (review 1 m5; review 2 4.3.1, 4.3.2; decision D13):
 * the simple admin menu lists each page once, leaves setup pages on Settings,
 * and shows developer pages only to our own team; the full (previous) menu
 * stays one switch away.
 */

const everything: AdminNavigationCapabilities = {
  enabledEntitlements: new Set([
    "branding.custom_domain.enable",
    "certification.enable",
    "gamification.enable",
    "analytics.dashboard.view",
    "data.export.enable",
  ]),
  canAccessWorkflowReview: true,
  canAccessStudio: true,
  canAccessModeration: true,
  canAccessAppealsReview: true,
};

const DEVELOPER_PAGES = [
  "/admin/config",
  "/admin/feature-flags",
  "/admin/entitlements",
  "/admin/extensions",
  "/admin/locales",
  "/admin/workflows",
  "/admin/readiness-policy",
  "/admin/competency",
];

const SETTINGS_PAGES = [
  "/admin/roles",
  "/admin/branding",
  "/admin/domains",
  "/admin/certificates/templates",
  "/admin/gamification",
  "/admin/notifications",
  "/admin/notifications/templates",
  "/admin/automation",
  "/admin/audit",
  "/admin/exports",
  "/admin/deletion-requests",
];

const hrefs = (capabilities: AdminNavigationCapabilities) =>
  filterAdminNavigation(ADMIN_PRIMARY_NAV, capabilities).map((item) => item.href);

const settingsHrefs = (capabilities: AdminNavigationCapabilities) =>
  flattenAdminSettingsItems(
    filterAdminSettingsSections(ADMIN_SETTINGS_SECTIONS, {
      ...capabilities,
      marketingEmailEnabled: true,
    }),
  ).map((item) => item.href);

describe("admin menu (S2.3)", () => {
  it("full menu is the previous menu, unchanged", () => {
    const full = hrefs({ ...everything, menuLayout: "full" });
    expect(full).toEqual(ADMIN_PRIMARY_NAV.map((item) => item.href));
    // No layout given means the previous menu too.
    expect(hrefs(everything)).toEqual(full);
  });

  it("simple menu keeps everyday pages and leaves setup pages on Settings", () => {
    const simple = hrefs({ ...everything, menuLayout: "simple" });
    expect(simple).toEqual([
      "/admin",
      "/admin/members",
      "/studio/courses",
      "/admin/moderation/cases",
      "/admin/moderation/appeals",
      "/admin/review",
      "/admin/certificates",
      "/admin/trading-competitions",
      "/admin/results-wall",
      "/admin/marketing",
      "/admin/sales",
      "/admin/manage",
      "/admin/sub-schools",
      "/admin/analytics",
      "/admin/reports",
      "/admin/insights",
    ]);
    for (const href of [...SETTINGS_PAGES, ...DEVELOPER_PAGES]) {
      expect(simple).not.toContain(href);
    }
    // Every page the simple menu drops is still a tile on Settings.
    const tiles = settingsHrefs({ ...everything, menuLayout: "simple", isDeveloper: false });
    for (const href of SETTINGS_PAGES) {
      expect(tiles).toContain(href);
    }
  });

  it("developer pages show only to our team, together under Developer", () => {
    const capabilities = { ...everything, menuLayout: "simple" as const, isDeveloper: true };
    const items = filterAdminNavigation(ADMIN_PRIMARY_NAV, capabilities).map((item) => ({
      ...item,
      simpleMenu: true,
      ...(item.developer ? { inDeveloperArea: true } : {}),
    }));
    expect(
      items
        .filter((item) => item.developer)
        .map((item) => item.href)
        .sort(),
    ).toEqual([...DEVELOPER_PAGES].sort());

    const groups = groupAdminNavigation(items);
    const developer = groups.find((group) => group.id === "developer");
    expect(developer?.label).toBe("Developer");
    expect(developer?.items.map((item) => item.href).sort()).toEqual([...DEVELOPER_PAGES].sort());
    // Analytics sits with Reports and Insights, not in a group of its own.
    expect(groups.find((group) => group.id === "analyse")?.items.map((item) => item.href)).toEqual([
      "/admin/analytics",
      "/admin/reports",
      "/admin/insights",
    ]);
    expect(groups.some((group) => group.id === "data")).toBe(false);
    for (const group of groups.filter((entry) => entry.id !== "developer")) {
      for (const item of group.items) {
        expect(DEVELOPER_PAGES).not.toContain(item.href);
      }
    }

    // Settings tiles follow the same rule.
    const forTeam = settingsHrefs(capabilities);
    const forClient = settingsHrefs({ ...capabilities, isDeveloper: false });
    for (const href of DEVELOPER_PAGES) {
      expect(forTeam).toContain(href);
      expect(forClient).not.toContain(href);
    }
    // The full menu shows them to everyone, as before.
    expect(settingsHrefs({ ...everything, menuLayout: "full" })).toEqual(
      expect.arrayContaining(DEVELOPER_PAGES),
    );
  });

  it("the full menu keeps developer pages in their old groups", () => {
    const groups = groupAdminNavigation(
      filterAdminNavigation(ADMIN_PRIMARY_NAV, { ...everything, menuLayout: "full" }),
    );
    expect(groups.some((group) => group.id === "developer")).toBe(false);
  });

  it("Settings offers the Admin menu switch", () => {
    expect(settingsHrefs({ ...everything, menuLayout: "simple" })).toContain("/admin/admin-menu");
  });

  it("Settings doesn't repeat pages the simple menu already lists", () => {
    const simple = settingsHrefs({ ...everything, menuLayout: "simple" });
    expect(simple).not.toContain("/admin/analytics");
    expect(simple).not.toContain("/admin/certificates");
    const full = settingsHrefs({ ...everything, menuLayout: "full" });
    expect(full).toContain("/admin/analytics");
    expect(full).toContain("/admin/certificates");
  });
});

describe("DEVELOPER_EMAILS (S2.3)", () => {
  const original = process.env["DEVELOPER_EMAILS"];
  afterEach(() => {
    if (original === undefined) {
      delete process.env["DEVELOPER_EMAILS"];
    } else {
      process.env["DEVELOPER_EMAILS"] = original;
    }
  });

  it("matches listed emails, ignoring case and spaces", () => {
    process.env["DEVELOPER_EMAILS"] = " Dev@Team.example.test, ops@team.example.test ";
    expect(isDeveloperEmail("dev@team.example.test")).toBe(true);
    expect(isDeveloperEmail("OPS@team.example.test")).toBe(true);
    expect(isDeveloperEmail("owner@client.example.test")).toBe(false);
    expect(isDeveloperEmail(null)).toBe(false);
  });

  it("nobody is a developer when the list is unset", () => {
    delete process.env["DEVELOPER_EMAILS"];
    expect(isDeveloperEmail("dev@team.example.test")).toBe(false);
  });
});
