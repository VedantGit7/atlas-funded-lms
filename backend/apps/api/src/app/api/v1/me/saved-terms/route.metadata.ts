import type { RouteMetadata } from "@atlas/api/route-metadata";
import { createTenantResourceRef } from "@atlas/authorization";

/**
 * The learner's saved glossary terms (competitor plan #9): the same
 * permission and resource as their saved lessons (`GET /api/v1/me/bookmarks`).
 */
export const routeMetadata = {
  permission: "enrollment.read",
  entitlement: null,
  audit: "none",
  auditExempt: "learner_activity",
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
