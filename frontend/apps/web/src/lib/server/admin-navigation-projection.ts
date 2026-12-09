import type { EntitlementView } from "@atlas/domain-config/schemas/entitlements";
import {
  ADMIN_PRIMARY_NAV,
  filterAdminNavigation,
  type AdminMenuLayout,
  type AdminNavItem,
} from "../../features/admin/admin-navigation";
import { isDeveloperEmail } from "./developer-access";
import { projectAdminOwnerCapabilities } from "../../features/admin/admin-owner-projection";
import type { AdminOwnerCapabilityProjection } from "../../features/admin/admin-owner-projection";
import { ServerApiError, serverApi } from "../server-api";

export type AdminNavigationProjection = {
  items: AdminNavItem[];
  enabledEntitlements: Set<string>;
  canAccessWorkflowReview: boolean;
  canAccessStudio: boolean;
  canAccessModeration: boolean;
  canAccessAppealsReview: boolean;
  pendingReviewCount: number | null;
  ownerCapabilities: AdminOwnerCapabilityProjection;
  mfaEnabled: boolean;
  /** The academy's Settings › Admin menu choice (QA S2.3). */
  menuLayout: AdminMenuLayout;
  /** On the server's DEVELOPER_EMAILS list. */
  isDeveloper: boolean;
};

function collectEnabledEntitlements(entitlements: EntitlementView[]): Set<string> {
  const enabled = new Set<string>();
  for (const entry of entitlements) {
    if (entry.enabled) {
      enabled.add(entry.key);
    }
  }
  return enabled;
}

async function probeWorkflowReviewAccess(): Promise<{
  canAccess: boolean;
  pendingCount: number | null;
}> {
  try {
    const response = await serverApi.get<{ data: unknown[] }>(
      "/api/v1/workflows?status=pending&limit=25",
    );
    return { canAccess: true, pendingCount: response.data.length };
  } catch (error) {
    if (error instanceof ServerApiError && (error.status === 401 || error.status === 403)) {
      return { canAccess: false, pendingCount: null };
    }
    return { canAccess: false, pendingCount: null };
  }
}

async function probeStudioAccess(): Promise<boolean> {
  try {
    await serverApi.get("/api/v1/courses?limit=1");
    return true;
  } catch (error) {
    if (error instanceof ServerApiError && (error.status === 401 || error.status === 403)) {
      return false;
    }
    return false;
  }
}

async function probeModerationAccess(): Promise<boolean> {
  try {
    await serverApi.get("/api/v1/moderation/cases?view=cases&limit=1");
    return true;
  } catch (error) {
    if (error instanceof ServerApiError && (error.status === 401 || error.status === 403)) {
      return false;
    }
    return false;
  }
}

async function probeAppealsReviewAccess(): Promise<boolean> {
  try {
    await serverApi.get("/api/v1/moderation/cases?view=appeals&limit=1");
    return true;
  } catch (error) {
    if (error instanceof ServerApiError && (error.status === 401 || error.status === 403)) {
      return false;
    }
    return false;
  }
}

async function loadEntitlements(): Promise<EntitlementView[]> {
  try {
    const response = await serverApi.get<{ data: EntitlementView[] }>("/api/v1/entitlements");
    return response.data;
  } catch (error) {
    if (error instanceof ServerApiError && (error.status === 401 || error.status === 403)) {
      return [];
    }
    throw error;
  }
}

async function loadAdminMenuLayout(): Promise<AdminMenuLayout> {
  try {
    const response = await serverApi.get<{ data: { layout: AdminMenuLayout } }>(
      "/api/v1/tenant-settings/admin-menu",
    );
    return response.data.layout === "full" ? "full" : "simple";
  } catch (error) {
    if (error instanceof ServerApiError && error.status === 401) {
      throw error;
    }
    // Unreadable setting: the trimmed menu, which is the default.
    return "simple";
  }
}

async function loadViewerEmail(): Promise<string | null> {
  try {
    const me = await serverApi.get<{
      data: { identity: { email?: string | null; emailNormalized?: string | null } };
    }>("/api/v1/me");
    return me.data.identity.emailNormalized ?? me.data.identity.email ?? null;
  } catch {
    return null;
  }
}

export async function loadAdminNavigationProjection(
  mfaEnabled = false,
  options?: {
    skipAuthenticatedProbes?: boolean;
    actorHasOwnerRank?: boolean;
    /** The signed-in account's email, when the caller already has /me. */
    viewerEmail?: string | null;
  },
): Promise<AdminNavigationProjection> {
  let enabledEntitlements = new Set<string>();
  let canAccessWorkflowReview = false;
  let canAccessStudio = false;
  let canAccessModeration = false;
  let canAccessAppealsReview = false;
  let pendingReviewCount: number | null = null;
  let menuLayout: AdminMenuLayout = "simple";
  const isDeveloper = isDeveloperEmail(
    options?.viewerEmail !== undefined ? options.viewerEmail : await loadViewerEmail(),
  );

  if (!options?.skipAuthenticatedProbes) {
    try {
      const [entitlements, workflowProbe, studioAccess, moderationAccess, appealsAccess, layout] =
        await Promise.all([
          loadEntitlements(),
          probeWorkflowReviewAccess(),
          probeStudioAccess(),
          probeModerationAccess(),
          probeAppealsReviewAccess(),
          loadAdminMenuLayout(),
        ]);

      enabledEntitlements = collectEnabledEntitlements(entitlements);
      canAccessWorkflowReview = workflowProbe.canAccess;
      pendingReviewCount = workflowProbe.pendingCount;
      canAccessStudio = studioAccess;
      canAccessModeration = moderationAccess;
      canAccessAppealsReview = appealsAccess;
      menuLayout = layout;
    } catch (error) {
      if (error instanceof ServerApiError && error.status === 401) {
        throw error;
      }
    }
  }

  const capabilities = {
    enabledEntitlements,
    canAccessWorkflowReview,
    canAccessStudio,
    canAccessModeration,
    canAccessAppealsReview,
    menuLayout,
    isDeveloper,
  };

  const items = filterAdminNavigation(ADMIN_PRIMARY_NAV, capabilities).map((item) =>
    menuLayout === "simple"
      ? { ...item, simpleMenu: true, ...(item.developer ? { inDeveloperArea: true } : {}) }
      : item,
  );

  return {
    items,
    enabledEntitlements,
    canAccessWorkflowReview,
    canAccessStudio,
    canAccessModeration,
    canAccessAppealsReview,
    pendingReviewCount,
    mfaEnabled,
    menuLayout,
    isDeveloper,
    ownerCapabilities: projectAdminOwnerCapabilities({
      actorHasOwnerRank: options?.actorHasOwnerRank === true,
    }),
  };
}
