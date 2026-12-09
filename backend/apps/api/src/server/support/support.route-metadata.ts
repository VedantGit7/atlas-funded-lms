import type { RouteMetadata } from "@atlas/api/route-metadata";
import { createTenantResourceRef } from "@atlas/authorization";

type LoaderCtx = { tenantId: string; actorMembershipId: string };

/**
 * A learner's own support conversations (QA R2 H27). They sit with the
 * learner's own inbox, so the owner-bound "own notifications" permission every
 * member has covers them; the service only ever reads the actor's own threads.
 */
function loadOwnSupportInboxRef(args: { ctx: LoaderCtx }) {
  return Promise.resolve(
    createTenantResourceRef({
      type: "support_inbox",
      id: args.ctx.actorMembershipId,
      tenantId: args.ctx.tenantId,
      ownerMembershipId: args.ctx.actorMembershipId,
    }),
  );
}

export const listMySupportMetadata = {
  permission: "notification.read.self",
  entitlement: null,
  audit: "none",
  rateLimit: "authenticatedTenantRead",
  idempotency: "none",
  resourceLoader: async ({ ctx }: { ctx: LoaderCtx }) => loadOwnSupportInboxRef({ ctx }),
} satisfies RouteMetadata;

export const writeMySupportMetadata = {
  permission: "notification.read.self",
  entitlement: null,
  audit: "none",
  auditExempt: "member_content",
  rateLimit: "authenticatedTenantWrite",
  idempotency: "required",
  resourceLoader: async ({ ctx }: { ctx: LoaderCtx }) => loadOwnSupportInboxRef({ ctx }),
} satisfies RouteMetadata;
