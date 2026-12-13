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

/** A practice set's questions with answer keys, for the Studio preview. */
export const getPracticeSetQuestionsRouteMetadata = {
  permission: "item_collection.manage",
  entitlement: null,
  audit: "none",
  rateLimit: "authenticatedTenantRead",
  idempotency: "none",
  resourceLoader: setResourceLoader,
} satisfies RouteMetadata;

/** Adds more uploaded questions to a practice set. */
export const postPracticeSetQuestionsRouteMetadata = {
  permission: "item_collection.manage",
  entitlement: null,
  audit: "required",
  rateLimit: "tenantMutation",
  idempotency: "required",
  resourceLoader: setResourceLoader,
} satisfies RouteMetadata;

export const routeMetadata = postPracticeSetQuestionsRouteMetadata;
