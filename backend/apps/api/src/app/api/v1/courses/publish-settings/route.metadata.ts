import type { RouteMetadata } from "@atlas/api/route-metadata";
import { loadCourseStudioCatalogResourceRef } from "../../../../../server/courses/load-course-resource-ref";

/** Anyone working in Studio reads it, so Publish says what it will do. */
export const getRouteMetadata = {
  permission: "course.read",
  entitlement: null,
  audit: "none",
  rateLimit: "authenticatedTenantRead",
  idempotency: "none",
  resourceLoader: async ({ ctx }) => loadCourseStudioCatalogResourceRef({ ctx }),
} satisfies RouteMetadata;

/** Changing it is an academy setting, like the publish workflow it lives on. */
export const putRouteMetadata = {
  permission: "workflow.definition.manage",
  entitlement: null,
  audit: "required",
  rateLimit: "tenantMutation",
  idempotency: "required",
} satisfies RouteMetadata;

export const routeMetadata = getRouteMetadata;
