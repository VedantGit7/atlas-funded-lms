import type { RouteMetadata } from "@atlas/api/route-metadata";
import { createTenantResourceRef } from "@atlas/authorization";

type LoaderCtx = { tenantId: string; actorMembershipId: string };

/**
 * Results wall (competitor plan #17). A learner's own results are their own
 * records, like their profile, so the profile permissions cover them; the
 * service only touches the actor's rows. Reviewing is academy settings work.
 */
function ownProfileRef(args: { ctx: LoaderCtx }) {
  return Promise.resolve(
    createTenantResourceRef({
      type: "member_profile",
      id: args.ctx.actorMembershipId,
      tenantId: args.ctx.tenantId,
      ownerMembershipId: args.ctx.actorMembershipId,
    }),
  );
}

function tenantConfigRef(args: { ctx: LoaderCtx }) {
  return Promise.resolve(
    createTenantResourceRef({
      type: "tenant_config",
      id: args.ctx.tenantId,
      tenantId: args.ctx.tenantId,
    }),
  );
}

export const readMyResultsMetadata = {
  permission: "profile.read",
  entitlement: null,
  audit: "none",
  rateLimit: "authenticatedTenantRead",
  idempotency: "none",
  resourceLoader: async ({ ctx }: { ctx: LoaderCtx }) => ownProfileRef({ ctx }),
} satisfies RouteMetadata;

export const writeMyResultsMetadata = {
  permission: "profile.update",
  entitlement: null,
  audit: "none",
  auditExempt: "learner_activity",
  rateLimit: "authenticatedTenantWrite",
  idempotency: "none",
  resourceLoader: async ({ ctx }: { ctx: LoaderCtx }) => ownProfileRef({ ctx }),
} satisfies RouteMetadata;

export const reviewResultsReadMetadata = {
  permission: "config.update",
  entitlement: null,
  audit: "none",
  rateLimit: "authenticatedTenantRead",
  idempotency: "none",
  resourceLoader: async ({ ctx }: { ctx: LoaderCtx }) => tenantConfigRef({ ctx }),
} satisfies RouteMetadata;

export const reviewResultsWriteMetadata = {
  permission: "config.update",
  entitlement: null,
  audit: "required",
  rateLimit: "authenticatedTenantWrite",
  idempotency: "none",
  resourceLoader: async ({ ctx }: { ctx: LoaderCtx }) => tenantConfigRef({ ctx }),
} satisfies RouteMetadata;
