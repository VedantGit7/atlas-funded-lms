import { NextResponse } from "next/server";
import { createPublicRouteHandler, resolveRequestTenant } from "@atlas/api";
import { withTenantTx } from "@atlas/db/with-tenant-tx";
import { listPublicGlossary } from "../../../../../server/glossary/glossary.service";
import { routeMetadata } from "./route.metadata";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The academy's published glossary A to Z, with today's term. */
export const GET = createPublicRouteHandler(routeMetadata, async ({ req, requestId }) => {
  const q = new URL(req.url).searchParams.get("q")?.trim().slice(0, 120) || undefined;
  const tenant = await resolveRequestTenant(req);
  const result = await withTenantTx(
    { tenantId: tenant.tenantId, requestId, allowAnonymousTenantRead: true },
    async (tx) => listPublicGlossary(tx, q),
  );
  return NextResponse.json(result, {
    status: 200,
    headers: { "cache-control": "public, max-age=60" },
  });
});
