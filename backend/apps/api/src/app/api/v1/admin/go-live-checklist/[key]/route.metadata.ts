import type { RouteMetadata } from "@atlas/api/route-metadata";

/** Skipping a go-live checklist item, or bringing it back (S3.8). */
export const putRouteMetadata = {
  permission: "config.update",
  entitlement: null,
  audit: "required",
  rateLimit: "tenantMutation",
  idempotency: "required",
} satisfies RouteMetadata;

export const routeMetadata = putRouteMetadata;
