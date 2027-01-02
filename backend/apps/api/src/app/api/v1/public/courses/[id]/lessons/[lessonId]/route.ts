import { NextResponse } from "next/server";
import { createPublicRouteHandler, resolveRequestTenant } from "@atlas/api";
import { withTenantTx } from "@atlas/db/with-tenant-tx";
import { publicLessonParamsSchema } from "../../../../../../../../server/lessons/public-lesson.schemas";
import { getPublicPreviewLesson } from "../../../../../../../../server/lessons/public-lesson.service";
import { lessonNotFound } from "../../../../../../../../server/lessons/lessons.errors";
import { routeMetadata } from "./route.metadata";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** A free preview lesson for visitors who aren't signed in. */
export const GET = createPublicRouteHandler(routeMetadata, async ({ req, requestId }) => {
  // …/public/courses/{id}/lessons/{lessonId}
  const segments = new URL(req.url).pathname.split("/").filter(Boolean);
  const params = publicLessonParamsSchema.safeParse({
    id: segments.at(-3),
    lessonId: segments.at(-1),
  });
  if (!params.success) throw lessonNotFound();

  const tenant = await resolveRequestTenant(req);
  const result = await withTenantTx(
    { tenantId: tenant.tenantId, requestId, allowAnonymousTenantRead: true },
    async (tx) =>
      getPublicPreviewLesson(
        tx,
        { tenantId: tenant.tenantId, requestId },
        params.data.id,
        params.data.lessonId,
      ),
  );
  return NextResponse.json(result, {
    status: 200,
    headers: { "cache-control": "public, max-age=30" },
  });
});
