import type { RouteMetadata } from "@atlas/api/route-metadata";

/**
 * Duplicating a course, saving it as a template, or starting a course from a
 * template (S3.9). Like creating a course; the service checks the source: a
 * course its author may manage, or any of the academy's templates.
 */
export const postRouteMetadata = {
  permission: "course.create",
  entitlement: null,
  audit: "required",
  rateLimit: "tenantMutation",
  idempotency: "required",
} satisfies RouteMetadata;

export const routeMetadata = postRouteMetadata;
