import { NextResponse } from "next/server";
import { createPublicRouteHandler, resolveRequestTenant } from "@atlas/api";
import { withTenantTx } from "@atlas/db/with-tenant-tx";
import { listPublicResults } from "../../../../../server/results-wall/results-wall.service";
import { routeMetadata } from "./route.metadata";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The academy's results wall: approved results only, never the proof (competitor plan #17). */
export const GET = createPublicRouteHandler(routeMetadata, async ({ req, requestId }) => {
  const kind = new URL(req.url).searchParams.get("kind")?.trim().slice(0, 40) || undefined;
  const tenant = await resolveRequestTenant(req);
  const result = await withTenantTx(
    { tenantId: tenant.tenantId, requestId, allowAnonymousTenantRead: true },
    async (tx) => listPublicResults(tx, kind),
  );
  return NextResponse.json(result, {
    status: 200,
    headers: { "cache-control": "public, max-age=60" },
  });
});
