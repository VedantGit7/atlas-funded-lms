import type { AdminRouteEntitlement } from "./admin-route-registry";

export type AdminNavItem = {
  href: string;
  label: string;
  entitlement?: AdminRouteEntitlement;
  requiresWorkflowReview?: boolean;
  requiresStudioAccess?: boolean;
  requiresModerationAccess?: boolean;
  requiresAppealsReview?: boolean;
  mobilePrimary?: boolean;
  externalShell?: "studio";
  /**
   * Developer pages (QA S2.3): in the simple menu only our own team sees them,
   * under "Developer". The pages still open by address for academy admins.
   */
  developer?: boolean;
  /**
   * Setup pages that also sit on Settings: the simple menu leaves them there
   * instead of listing them twice (QA S2.3).
   */
  settingsOnly?: boolean;
  /** Set by the projection when the academy uses the simple menu. */
  simpleMenu?: boolean;
  /** Set by the projection: list it under "Developer" (simple menu only). */
  inDeveloperArea?: boolean;
};

export const ADMIN_PRIMARY_NAV: readonly AdminNavItem[] = [
  { href: "/admin", label: "Dashboard", mobilePrimary: true },
  { href: "/admin/members", label: "Members", mobilePrimary: true },
  { href: "/admin/roles", label: "Roles", settingsOnly: true },
  { href: "/admin/branding", label: "Branding", settingsOnly: true },
  {
    href: "/admin/domains",
    label: "Domains",
    entitlement: "branding.custom_domain.enable",
    settingsOnly: true,
  },
  { href: "/admin/config", label: "Configuration", developer: true },
  { href: "/admin/feature-flags", label: "Feature Flags", developer: true },
  { href: "/admin/entitlements", label: "Entitlements", developer: true },
  {
    href: "/studio/courses",
    label: "Content",
    requiresStudioAccess: true,
    externalShell: "studio",
  },
  {
    href: "/admin/moderation/cases",
    label: "Moderation Queue",
    requiresModerationAccess: true,
  },
  {
    href: "/admin/moderation/appeals",
    label: "Appeals",
    requiresAppealsReview: true,
  },
  { href: "/admin/review", label: "Review", requiresWorkflowReview: true },
  { href: "/admin/competency", label: "Competency", developer: true },
  {
    href: "/admin/certificates/templates",
    label: "Cert Templates",
    entitlement: "certification.enable",
    settingsOnly: true,
  },
  { href: "/admin/certificates", label: "Certificates", entitlement: "certification.enable" },
  {
    href: "/admin/gamification",
    label: "Gamification",
    entitlement: "gamification.enable",
    settingsOnly: true,
  },
  {
    href: "/admin/trading-competitions",
    label: "Trading Competitions",
    entitlement: "gamification.enable",
  },
  // Learners' results waiting for review before the public wall (competitor plan #17).
  { href: "/admin/results-wall", label: "Results Wall" },
  { href: "/admin/notifications", label: "Notifications", settingsOnly: true },
  {
    href: "/admin/notifications/templates",
    label: "Notification Templates",
    settingsOnly: true,
  },
  { href: "/admin/automation", label: "Automation", settingsOnly: true },
  { href: "/admin/workflows", label: "Workflows", developer: true },
  { href: "/admin/locales", label: "Locales", developer: true },
  { href: "/admin/extensions", label: "Extensions", developer: true },
  { href: "/admin/readiness-policy", label: "Readiness Policy", developer: true },
  { href: "/admin/marketing", label: "Marketing" },
  { href: "/admin/sales", label: "Sales" },
  { href: "/admin/manage", label: "Manage" },
  { href: "/admin/sub-schools", label: "Sub-Schools" },
  { href: "/admin/analytics", label: "Analytics", entitlement: "analytics.dashboard.view" },
  { href: "/admin/reports", label: "Reports" },
  { href: "/admin/insights", label: "Insights", entitlement: "analytics.dashboard.view" },
  { href: "/admin/audit", label: "Audit Log", settingsOnly: true },
  {
    href: "/admin/exports",
    label: "Academy data snapshot",
    entitlement: "data.export.enable",
    settingsOnly: true,
  },
  {
    href: "/admin/deletion-requests",
    label: "Data deletion",
    mobilePrimary: true,
    settingsOnly: true,
  },
] as const;

export type EnabledEntitlements = ReadonlySet<string>;

/** "simple" is the trimmed menu (QA S2.3); "full" is the previous menu (D13). */
export type AdminMenuLayout = "simple" | "full";

export type AdminNavigationCapabilities = {
  enabledEntitlements: EnabledEntitlements;
  canAccessWorkflowReview: boolean;
  canAccessStudio: boolean;
  canAccessModeration: boolean;
  canAccessAppealsReview: boolean;
  /** Defaults to "full", the menu as it was before S2.3. */
  menuLayout?: AdminMenuLayout;
  /** The signed-in account is on the server's DEVELOPER_EMAILS list. */
  isDeveloper?: boolean;
};

/** Whether the item shows in this menu layout, before plan and access checks. */
export function isAdminNavItemInLayout(
  item: Pick<AdminNavItem, "developer" | "settingsOnly">,
  capabilities: Pick<AdminNavigationCapabilities, "menuLayout" | "isDeveloper">,
): boolean {
  if ((capabilities.menuLayout ?? "full") === "full") {
    return true;
  }
  if (item.developer) {
    return capabilities.isDeveloper === true;
  }
  return !item.settingsOnly;
}

export function filterAdminNavigation(
  items: readonly AdminNavItem[],
  capabilities: AdminNavigationCapabilities,
): AdminNavItem[] {
  return items.filter((item) => {
    if (!isAdminNavItemInLayout(item, capabilities)) {
      return false;
    }
    if (item.entitlement && !capabilities.enabledEntitlements.has(item.entitlement)) {
      return false;
    }
    if (item.requiresWorkflowReview && !capabilities.canAccessWorkflowReview) {
      return false;
    }
    if (item.requiresStudioAccess && !capabilities.canAccessStudio) {
      return false;
    }
    if (item.requiresModerationAccess && !capabilities.canAccessModeration) {
      return false;
    }
    if (item.requiresAppealsReview && !capabilities.canAccessAppealsReview) {
      return false;
    }
    return true;
  });
}

export function isAdminEntitlementEnabled(
  enabledEntitlements: EnabledEntitlements,
  key: AdminRouteEntitlement,
): boolean {
  return enabledEntitlements.has(key);
}
