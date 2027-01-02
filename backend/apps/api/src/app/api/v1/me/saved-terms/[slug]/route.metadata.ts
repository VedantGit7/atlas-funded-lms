import type { RouteMetadata } from "@atlas/api/route-metadata";
import { routeMetadata as savedTermsListMetadata } from "../route.metadata";

/**
 * Whether the learner saved one glossary term, and saving or removing it: the
 * same permission and resource as the saved-terms list. Written out in full so
 * the CI route checks can read each method's settings.
 */
export const getSavedTermRouteMetadata = {
  permission: "enrollment.read",
  entitlement: null,
  audit: "none",
  auditExempt: "learner_activity",
  rateLimit: "authenticatedTenantRead",
  idempotency: "none",
  resourceLoader: savedTermsListMetadata.resourceLoader,
} satisfies RouteMetadata;

export const putSavedTermRouteMetadata = {
  permission: "enrollment.read",
  entitlement: null,
  audit: "none",
  auditExempt: "learner_activity",
  rateLimit: "tenantMutation",
  idempotency: "none",
  resourceLoader: savedTermsListMetadata.resourceLoader,
} satisfies RouteMetadata;

export const deleteSavedTermRouteMetadata = {
  permission: "enrollment.read",
  entitlement: null,
  audit: "none",
  auditExempt: "learner_activity",
  rateLimit: "tenantMutation",
  idempotency: "none",
  resourceLoader: savedTermsListMetadata.resourceLoader,
} satisfies RouteMetadata;

export const routeMetadata = putSavedTermRouteMetadata;
