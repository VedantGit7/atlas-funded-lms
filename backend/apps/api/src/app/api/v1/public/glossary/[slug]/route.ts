import { NextResponse } from "next/server";
import { createPublicRouteHandler, resolveRequestTenant } from "@atlas/api";
import { AtlasHttpError } from "@atlas/core/http/errors";
import { withTenantTx } from "@atlas/db/with-tenant-tx";
import { publicGlossarySlugParamsSchema } from "../../../../../../server/glossary/glossary.schemas";
import { getPublicGlossaryTerm } from "../../../../../../server/glossary/glossary.service";
import { routeMetadata } from "./route.metadata";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** One published glossary term: its page, and the hover card inside lessons. */
export const GET = createPublicRouteHandler(routeMetadata, async ({ req, requestId }) => {
  const segments = new URL(req.url).pathname.split("/").filter(Boolean);
  const params = publicGlossarySlugParamsSchema.safeParse({
    slug: decodeURIComponent(segments.at(-1) ?? ""),
  });
  if (!params.success) {
    throw new AtlasHttpError({ code: "VALIDATION_ERROR", status: 404, message: "Term not found." });
  }
  const tenant = await resolveRequestTenant(req);
  const result = await withTenantTx(
    { tenantId: tenant.tenantId, requestId, allowAnonymousTenantRead: true },
    async (tx) => getPublicGlossaryTerm(tx, params.data.slug),
  );
  return NextResponse.json(result, {
    status: 200,
    headers: { "cache-control": "public, max-age=60" },
  });
});
