import type { RouteMetadata } from "@atlas/api/route-metadata";
import { loadLessonParentCourseResourceRef } from "../../../../../../server/courses/load-course-resource-ref";

/**
 * The learner's bookmark on a lesson (competitor plan #9): the same check as
 * the learner's own lesson progress, so only a lesson they can read is saved.
 * Each method's settings are written out in full so the CI route checks can
 * read them.
 */
export const getBookmarkRouteMetadata = {
  permission: "progress.read",
  entitlement: null,
  audit: "none",
  auditExempt: "learner_activity",
  rateLimit: "authenticatedTenantRead",
  idempotency: "none",
  resourceLoader: async ({ tx, ctx, params }) => {
    const lessonId = params["id"];
    if (!lessonId) throw new Error("Missing lesson id");
    return await loadLessonParentCourseResourceRef({ tx, ctx, lessonId, requirePublished: true });
  },
} satisfies RouteMetadata;

export const putBookmarkRouteMetadata = {
  permission: "progress.read",
  entitlement: null,
  audit: "none",
  auditExempt: "learner_activity",
  rateLimit: "tenantMutation",
  idempotency: "none",
  resourceLoader: getBookmarkRouteMetadata.resourceLoader,
} satisfies RouteMetadata;

export const deleteBookmarkRouteMetadata = {
  permission: "progress.read",
  entitlement: null,
  audit: "none",
  auditExempt: "learner_activity",
  rateLimit: "tenantMutation",
  idempotency: "none",
  resourceLoader: getBookmarkRouteMetadata.resourceLoader,
} satisfies RouteMetadata;

export const routeMetadata = putBookmarkRouteMetadata;
