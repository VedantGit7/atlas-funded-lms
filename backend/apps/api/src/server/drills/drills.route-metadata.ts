import type { RouteMetadata } from "@atlas/api/route-metadata";
import { loadLessonParentCourseResourceRef } from "../courses/load-course-resource-ref";

/**
 * Trading drills (competitor plan #13). Learners use the same check as their
 * own lesson progress (a lesson they can read); Studio settings use the same
 * check as editing the lesson.
 */
function lessonId(params: Record<string, string | undefined>): string {
  const id = params["id"];
  if (!id) throw new Error("Missing lesson id");
  return id;
}

export const learnerDrillReadMetadata = {
  permission: "progress.read",
  entitlement: null,
  audit: "none",
  rateLimit: "authenticatedTenantRead",
  idempotency: "none",
  resourceLoader: async ({ tx, ctx, params }) =>
    loadLessonParentCourseResourceRef({
      tx,
      ctx,
      lessonId: lessonId(params),
      requirePublished: true,
    }),
} satisfies RouteMetadata;

export const learnerDrillActionMetadata = {
  permission: "progress.read",
  entitlement: null,
  audit: "none",
  auditExempt: "learner_activity",
  rateLimit: "tenantMutation",
  idempotency: "none",
  resourceLoader: learnerDrillReadMetadata.resourceLoader,
} satisfies RouteMetadata;

export const studioDrillReadMetadata = {
  permission: "course.update",
  entitlement: null,
  audit: "none",
  rateLimit: "authenticatedTenantRead",
  idempotency: "none",
  resourceLoader: async ({ tx, ctx, params }) =>
    loadLessonParentCourseResourceRef({
      tx,
      ctx,
      lessonId: lessonId(params),
      requirePublished: false,
    }),
} satisfies RouteMetadata;

export const studioDrillWriteMetadata = {
  permission: "course.update",
  entitlement: null,
  audit: "required",
  rateLimit: "tenantMutation",
  idempotency: "required",
  resourceLoader: studioDrillReadMetadata.resourceLoader,
} satisfies RouteMetadata;
