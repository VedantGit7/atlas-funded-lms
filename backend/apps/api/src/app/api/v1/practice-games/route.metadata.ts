import type { RouteMetadata } from "@atlas/api/route-metadata";
import {
  loadItemCatalogResourceRef,
  loadItemCollectionManageResourceRef,
} from "@atlas/api-server/item-registry/item-registry.resource-loaders";

/** Studio › Practice games: the games, their sets and the courses to link them to. */
export const getPracticeGamesRouteMetadata = {
  permission: "item.read",
  entitlement: null,
  audit: "none",
  rateLimit: "authenticatedTenantRead",
  idempotency: "none",
  resourceLoader: async ({ ctx }) => loadItemCatalogResourceRef({ ctx }),
} satisfies RouteMetadata;

export const routeMetadata = getPracticeGamesRouteMetadata;

/** Adds uploaded questions to a game as a new practice set. */
export const postPracticeSetRouteMetadata = {
  permission: "item_collection.manage",
  entitlement: null,
  audit: "required",
  rateLimit: "tenantMutation",
  idempotency: "required",
  resourceLoader: async ({ ctx }) => loadItemCollectionManageResourceRef({ ctx }),
} satisfies RouteMetadata;
