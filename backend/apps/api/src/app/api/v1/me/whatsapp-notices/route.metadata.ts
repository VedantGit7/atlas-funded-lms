import type { RouteMetadata } from "@atlas/api/route-metadata";
import { createTenantResourceRef } from "@atlas/authorization";

const selfResourceLoader: RouteMetadata["resourceLoader"] = ({ ctx }) =>
  Promise.resolve(
    createTenantResourceRef({
      type: "member_profile",
      id: ctx.actorMembershipId,
      tenantId: ctx.tenantId,
      ownerMembershipId: ctx.actorMembershipId,
    }),
  );

export const getWhatsappOptInRouteMetadata = {
  permission: "profile.read",
  entitlement: null,
  audit: "none",
  rateLimit: "authenticatedTenantRead",
  idempotency: "none",
  resourceLoader: selfResourceLoader,
} satisfies RouteMetadata;

/** The opt-in row itself records the agreement: number, words and date. */
export const putWhatsappOptInRouteMetadata = {
  permission: "profile.update",
  entitlement: null,
  audit: "none",
  auditExempt: "own_preferences",
  rateLimit: "tenantMutation",
  idempotency: "required",
  resourceLoader: selfResourceLoader,
} satisfies RouteMetadata;
