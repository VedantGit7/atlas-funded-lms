import type { RouteMetadata } from "@atlas/api/route-metadata";

/** The go-live checklist (S3.8): whoever can read the academy's settings. */
export const getRouteMetadata = {
  permission: "config.read",
  entitlement: null,
  audit: "none",
  rateLimit: "authenticatedTenantRead",
  idempotency: "none",
} satisfies RouteMetadata;

export const routeMetadata = getRouteMetadata;
