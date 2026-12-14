import { can, createTenantResourceRef } from "@atlas/authorization";
import type { TenantTx } from "@atlas/db";

/**
 * Who may manage a learning path in the studio: its creator, or a role that
 * bypasses resource checks (admins and owners). Asks `can()` the same question
 * the routes ask, as course-studio-access.ts does for courses; another
 * instructor is still refused.
 */

type AccessCtx = { tenantId: string; actorMembershipId: string; requestId: string };

type ManagePermission = "learning_path.update" | "learning_path.delete" | "learning_path.publish";

async function allowed(
  tx: TenantTx,
  ctx: AccessCtx,
  permission: ManagePermission,
  resource: { id: string; ownerMembershipId: string | null },
): Promise<boolean> {
  const decision = await can({
    tx,
    actor: { tenantId: ctx.tenantId, membershipId: ctx.actorMembershipId },
    permission,
    resource: createTenantResourceRef({
      type: "learning_path",
      id: resource.id,
      tenantId: ctx.tenantId,
      ownerMembershipId: resource.ownerMembershipId,
    }),
    ctx: { tenantId: ctx.tenantId, requestId: ctx.requestId },
  });
  return decision.allowed;
}

/** True for the path's creator, and for admins and owners. */
export async function canManagePath(
  tx: TenantTx,
  ctx: AccessCtx,
  permission: ManagePermission,
  path: { id: string; createdByMembershipId: string | null },
): Promise<boolean> {
  if (path.createdByMembershipId === ctx.actorMembershipId) return true;
  return allowed(tx, ctx, permission, {
    id: path.id,
    ownerMembershipId: path.createdByMembershipId,
  });
}

/** True for admins and owners, whose studio list shows every path in the academy. */
export async function canManageEveryPath(tx: TenantTx, ctx: AccessCtx): Promise<boolean> {
  return allowed(tx, ctx, "learning_path.update", { id: ctx.tenantId, ownerMembershipId: null });
}
