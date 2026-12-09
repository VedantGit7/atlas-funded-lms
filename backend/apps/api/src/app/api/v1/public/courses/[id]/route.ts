import { NextResponse } from "next/server";
import { createPublicRouteHandler, resolveRequestTenant } from "@atlas/api";
import { withTenantTx } from "@atlas/db/with-tenant-tx";
import { publicCourseIdParamsSchema } from "../../../../../../server/courses/public-courses.schemas";
import { getPublicCourse } from "../../../../../../server/courses/public-courses.service";
import { courseNotFound } from "../../../../../../server/courses/courses.errors";
import { routeMetadata } from "./route.metadata";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = createPublicRouteHandler(routeMetadata, async ({ req, requestId }) => {
  const id = new URL(req.url).pathname.split("/").filter(Boolean).at(-1);
  const params = publicCourseIdParamsSchema.safeParse({ id });
  if (!params.success) throw courseNotFound();

  const tenant = await resolveRequestTenant(req);
  const result = await withTenantTx(
    { tenantId: tenant.tenantId, requestId, allowAnonymousTenantRead: true },
    async (tx) => getPublicCourse(tx, tenant.tenantId, params.data.id),
  );
  return NextResponse.json(result, {
    status: 200,
    headers: { "cache-control": "public, max-age=30" },
  });
});
