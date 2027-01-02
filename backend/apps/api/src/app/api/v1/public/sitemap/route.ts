import { NextResponse } from "next/server";
import { createPublicRouteHandler, resolveRequestTenant } from "@atlas/api";
import { withTenantTx } from "@atlas/db/with-tenant-tx";
import { getPublicSitemap } from "../../../../../server/courses/public-sitemap.service";
import { routeMetadata } from "./route.metadata";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The academy's public pages, for the web app's sitemap.xml. */
export const GET = createPublicRouteHandler(routeMetadata, async ({ req, requestId }) => {
  const tenant = await resolveRequestTenant(req);
  const result = await withTenantTx(
    { tenantId: tenant.tenantId, requestId, allowAnonymousTenantRead: true },
    async (tx) => getPublicSitemap(tx, tenant.tenantId),
  );
  return NextResponse.json(result, {
    status: 200,
    headers: { "cache-control": "public, max-age=300" },
  });
});
