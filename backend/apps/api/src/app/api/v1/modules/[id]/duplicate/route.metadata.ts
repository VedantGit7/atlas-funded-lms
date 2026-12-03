import type { RouteMetadata } from "@atlas/api/route-metadata";
import { loadModuleParentCourseResourceRef } from "../../../../../../server/courses/load-course-resource-ref";

/** Duplicating a section, with its lessons, right after itself (S3.9). */
export const postRouteMetadata = {
  permission: "course.update",
  entitlement: null,
  audit: "required",
  rateLimit: "tenantMutation",
  idempotency: "required",
  resourceLoader: async ({ tx, ctx, params }) => {
    const moduleId = params["id"];
    if (!moduleId) throw new Error("Missing module id");
    return await loadModuleParentCourseResourceRef({ tx, ctx, moduleId });
  },
} satisfies RouteMetadata;

export const routeMetadata = postRouteMetadata;
