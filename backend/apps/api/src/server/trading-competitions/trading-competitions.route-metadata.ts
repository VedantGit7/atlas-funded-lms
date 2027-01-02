import type { RouteMetadata } from "@atlas/api/route-metadata";
import { createTenantResourceRef } from "@atlas/authorization";

type LoaderCtx = { tenantId: string; actorMembershipId: string };

/**
 * Trading competitions sit with the academy's other recognition features, so
 * they reuse the gamification permissions and plan feature rather than adding
 * new permission keys to every academy's roles:
 *
 * - admins run competitions with `leaderboard.manage`;
 * - learners browse and read leaderboards with `leaderboard.read`;
 * - a learner's own entry (joining, trading, reflection) is theirs, like their
 *   profile, so `profile.update` covers it and the service only ever touches
 *   the actor's own entry.
 */

function competitionCatalogRef(ctx: LoaderCtx) {
  return Promise.resolve(
    createTenantResourceRef({
      type: "trading_competition",
      id: ctx.tenantId,
      tenantId: ctx.tenantId,
    }),
  );
}

function ownEntryRef(ctx: LoaderCtx) {
  return Promise.resolve(
    createTenantResourceRef({
      type: "trading_competition_entry",
      id: ctx.actorMembershipId,
      tenantId: ctx.tenantId,
      ownerMembershipId: ctx.actorMembershipId,
    }),
  );
}

export const adminReadCompetitionsMetadata = {
  permission: "leaderboard.manage",
  entitlement: "gamification.enable",
  audit: "none",
  rateLimit: "authenticatedTenantRead",
  idempotency: "none",
  resourceLoader: async ({ ctx }: { ctx: LoaderCtx }) => competitionCatalogRef(ctx),
} satisfies RouteMetadata;

export const adminWriteCompetitionsMetadata = {
  permission: "leaderboard.manage",
  entitlement: "gamification.enable",
  audit: "required",
  rateLimit: "tenantMutation",
  idempotency: "required",
  resourceLoader: async ({ ctx }: { ctx: LoaderCtx }) => competitionCatalogRef(ctx),
} satisfies RouteMetadata;

export const learnerReadCompetitionsMetadata = {
  permission: "leaderboard.read",
  entitlement: "gamification.enable",
  audit: "none",
  rateLimit: "authenticatedTenantRead",
  idempotency: "none",
  resourceLoader: async ({ ctx }: { ctx: LoaderCtx }) => competitionCatalogRef(ctx),
} satisfies RouteMetadata;

export const learnerOwnEntryReadMetadata = {
  permission: "leaderboard.read",
  entitlement: "gamification.enable",
  audit: "none",
  rateLimit: "authenticatedTenantRead",
  idempotency: "none",
  resourceLoader: async ({ ctx }: { ctx: LoaderCtx }) => ownEntryRef(ctx),
} satisfies RouteMetadata;

export const learnerOwnEntryWriteMetadata = {
  permission: "profile.update",
  entitlement: "gamification.enable",
  audit: "none",
  auditExempt: "learner_activity",
  rateLimit: "authenticatedTenantWrite",
  idempotency: "required",
  resourceLoader: async ({ ctx }: { ctx: LoaderCtx }) => ownEntryRef(ctx),
} satisfies RouteMetadata;
