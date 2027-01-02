import type { RouteMetadata } from "@atlas/api/route-metadata";
import { createTenantResourceRef } from "@atlas/authorization";

/**
 * The learner's own quizzes waiting before the next attempt: the same permission
 * and resource as the learner's own courses (`GET /api/v1/me/courses`).
 */
export const routeMetadata = {
  permission: "enrollment.read",
  entitlement: null,
  audit: "none",
  rateLimit: "authenticatedTenantRead",
  idempotency: "none",
  resourceLoader: async ({ ctx }) =>
    createTenantResourceRef({
      type: "member_enrollments",
      id: ctx.actorMembershipId,
      tenantId: ctx.tenantId,
      ownerMembershipId: ctx.actorMembershipId,
      relationships: { selfEnrollmentList: ctx.actorMembershipId },
    }),
} satisfies RouteMetadata;
