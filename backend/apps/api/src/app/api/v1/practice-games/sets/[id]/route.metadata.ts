import type { RouteMetadata } from "@atlas/api/route-metadata";
import { loadItemCollectionResourceRef } from "@atlas/api-server/item-registry/item-registry.resource-loaders";

const setResourceLoader = async ({
  tx,
  ctx,
  params,
}: {
  tx: Parameters<typeof loadItemCollectionResourceRef>[0]["tx"];
  ctx: Parameters<typeof loadItemCollectionResourceRef>[0]["ctx"];
  params: Record<string, string>;
}) => {
  const setId = params["id"];
  if (!setId) throw new Error("Missing practice set id");
  return loadItemCollectionResourceRef({ tx, ctx, collectionId: setId });
};

/** Renames a practice set, links it to a course, or switches it on or off. */
export const patchPracticeSetRouteMetadata = {
  permission: "item_collection.manage",
  entitlement: null,
  audit: "required",
  rateLimit: "tenantMutation",
  idempotency: "required",
  resourceLoader: setResourceLoader,
} satisfies RouteMetadata;

/** Deletes a practice set and the questions only it uses. */
export const deletePracticeSetRouteMetadata = {
  permission: "item_collection.manage",
  entitlement: null,
  audit: "required",
  rateLimit: "tenantMutation",
  idempotency: "required",
  resourceLoader: setResourceLoader,
} satisfies RouteMetadata;

export const routeMetadata = patchPracticeSetRouteMetadata;
