import type { EntitlementView } from "@atlas/domain-config/schemas/entitlements";
import {
  filterLearnerNavigation,
  LEARNER_PRIMARY_NAV,
  type LearnerNavItem,
} from "../../features/learner/learner-navigation";
import { ServerApiError, serverApi } from "../server-api";
export type LearnerNavigationProjection = {
  items: LearnerNavItem[];
  enabledEntitlements: Set<string>;
};

function fallbackLearnerNavigationProjection(): LearnerNavigationProjection {
  return {
    items: filterLearnerNavigation(LEARNER_PRIMARY_NAV, new Set()).filter(
      (item) => item.href !== "/newsfeed",
    ),
    enabledEntitlements: new Set(),
  };
}

function collectEnabledEntitlements(entitlements: EntitlementView[]): Set<string> {
  const enabled = new Set<string>();
  for (const entry of entitlements) {
    if (entry.enabled) {
      enabled.add(entry.key);
    }
  }
  return enabled;
}

async function loadLeaderboardsPublic(): Promise<boolean> {
  try {
    const response = await serverApi.get<{ data: { leaderboardsPublic: boolean } }>(
      "/api/v1/gamification/config",
    );
    return response.data.leaderboardsPublic;
  } catch {
    // Config is optional for shell rendering; default to visible when unavailable.
    return true;
  }
}

async function loadNewsfeedEnabled(): Promise<boolean> {
  try {
    const response = await serverApi.get<{ data: { enabled: boolean } }>(
      "/api/v1/public/marketing/newsfeeds/settings",
    );
    return response.data.enabled;
  } catch {
    return false;
  }
}

/**
 * Menu items that are only worth showing once the academy has put something
 * in them (QA S2.1, review 1 M42 and internal 7.6): each reads the learner's
 * own list, one item, through the same endpoint and permission as its page.
 */
const CONTENT_ITEMS: ReadonlyArray<{
  href: string;
  path: string;
  hasContent: (data: Record<string, unknown>) => boolean;
}> = [
  { href: "/roadmap", path: "/api/v1/learning-paths?limit=1", hasContent: nonEmpty("items") },
  { href: "/resources", path: "/api/v1/me/resources?limit=1", hasContent: nonEmpty("items") },
  { href: "/diagnostic/me", path: "/api/v1/me/diagnostics", hasContent: nonEmpty("items") },
  { href: "/readiness", path: "/api/v1/me/competency", hasContent: nonEmpty("composites") },
];

function nonEmpty(key: string) {
  return (data: Record<string, unknown>) => {
    const list = data[key];
    return Array.isArray(list) && list.length > 0;
  };
}

/** Hrefs of content items with nothing in them yet, or that the learner can't open. */
export async function loadEmptyLearnerSections(): Promise<Set<string>> {
  const results = await Promise.all(
    CONTENT_ITEMS.map(async (item) => {
      try {
        const response = await serverApi.get<{ data: Record<string, unknown> }>(item.path);
        return item.hasContent(response.data) ? null : item.href;
      } catch (error) {
        // Refused or missing: the page would only say so. Any other failure
        // keeps the item, and its page explains what went wrong.
        return error instanceof ServerApiError && [403, 404].includes(error.status)
          ? item.href
          : null;
      }
    }),
  );
  return new Set(results.filter((href): href is string => href !== null));
}

export async function loadLearnerNavigationProjection(): Promise<LearnerNavigationProjection> {
  try {
    const [response, emptySections] = await Promise.all([
      serverApi.get<{ data: EntitlementView[] }>("/api/v1/entitlements"),
      loadEmptyLearnerSections(),
    ]);
    const enabledEntitlements = collectEnabledEntitlements(response.data);
    let items = filterLearnerNavigation(LEARNER_PRIMARY_NAV, enabledEntitlements).filter(
      (item) => !emptySections.has(item.href),
    );

    if (enabledEntitlements.has("gamification.enable")) {
      const leaderboardsPublic = await loadLeaderboardsPublic();
      if (!leaderboardsPublic) {
        items = items.filter((item) => item.href !== "/leaderboards");
      }
    }

    const newsfeedEnabled = await loadNewsfeedEnabled();
    if (!newsfeedEnabled) {
      items = items.filter((item) => item.href !== "/newsfeed");
    }

    return {
      items,
      enabledEntitlements,
    };
  } catch {
    // Entitlements are optional for shell rendering. Membership/auth is enforced by
    // /api/v1/me; if entitlements are unavailable, show core navigation only.
    return fallbackLearnerNavigationProjection();
  }
}
