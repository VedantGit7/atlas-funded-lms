import type { RouteMetadata } from "@atlas/api/route-metadata";
import { createTenantResourceRef } from "@atlas/authorization";

type LoaderCtx = { tenantId: string; actorMembershipId: string };

/**
 * The free trading tools (QA review 1 D4) are the learner's own records, like
 * their profile and preferences, so the permission every member has for their
 * own profile covers them; the service only ever touches the actor's rows.
 */
function loadOwnTradingToolsRef(args: { ctx: LoaderCtx }) {
  return Promise.resolve(
    createTenantResourceRef({
      type: "member_trading_tools",
      id: args.ctx.actorMembershipId,
      tenantId: args.ctx.tenantId,
      ownerMembershipId: args.ctx.actorMembershipId,
    }),
  );
}

export const readMyTradingToolsMetadata = {
  permission: "profile.read",
  entitlement: null,
  audit: "none",
  rateLimit: "authenticatedTenantRead",
  idempotency: "none",
  resourceLoader: async ({ ctx }: { ctx: LoaderCtx }) => loadOwnTradingToolsRef({ ctx }),
} satisfies RouteMetadata;

export const writeMyTradingToolsMetadata = {
  permission: "profile.update",
  entitlement: null,
  audit: "none",
  auditExempt: "learner_activity",
  rateLimit: "authenticatedTenantWrite",
  idempotency: "required",
  resourceLoader: async ({ ctx }: { ctx: LoaderCtx }) => loadOwnTradingToolsRef({ ctx }),
} satisfies RouteMetadata;
