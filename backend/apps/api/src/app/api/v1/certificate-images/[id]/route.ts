import { enforceIngressRateLimit } from "@atlas/api/rate-limit";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  authenticateTenantRequest,
  enforceTenantRouteRateLimit,
  runProtectedTenantRouteHandler,
  toSafeErrorEnvelope,
} from "@atlas/api";
import { getOrCreateRequestId } from "@atlas/core/request/request-id";
import { attachRequestIdHeader } from "@atlas/observability";
import { withTenantTx } from "@atlas/db/with-tenant-tx";
import { requireActiveMembership } from "@atlas/membership";
import {
  listCertificateImages,
  readCertificateImage,
} from "@atlas/storage/certificate-image.service";
import { certificateImageNotFound } from "../../../../../server/certificates/certificate-images";
import { routeMetadata } from "./route.metadata";

const paramsSchema = z.object({ id: z.uuid() });

/**
 * A picture uploaded for this academy's certificate designs. The bytes come
 * through the API rather than a redirect to storage, so the design canvas can
 * draw them and the address in the design never expires.
 */
export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const requestId = getOrCreateRequestId(req.headers);
  try {
    await enforceIngressRateLimit({ req, plane: "tenant", requestId });
    const params = paramsSchema.safeParse(await context.params);
    if (!params.success) throw certificateImageNotFound();
    const { id } = params.data;

    const { sessionUser, tenant, principal } = await authenticateTenantRequest(req);
    await enforceTenantRouteRateLimit({
      tenantId: tenant.tenantId,
      principalId: principal.id,
      metadata: routeMetadata,
      requestId,
    });

    const [image] = await withTenantTx(
      { tenantId: tenant.tenantId, requestId, allowAnonymousTenantRead: true },
      async (tx) => {
        const membership = await requireActiveMembership({
          tx,
          tenantId: tenant.tenantId,
          authPrincipalId: principal.id,
        });
        return runProtectedTenantRouteHandler({
          sessionAssuranceLevel: sessionUser.sessionAssuranceLevel,
          rateLimitEnforced: true,
          tx,
          ctx: {
            tenantId: tenant.tenantId,
            actorMembershipId: membership.membershipId,
            requestId,
          },
          metadata: routeMetadata,
          params: { id },
          input: {},
          handler: async ({ tx }) => listCertificateImages(tx, [id]),
        });
      },
    );
    // Object storage only after the transaction has returned its connection.
    const body = image ? await readCertificateImage(image) : null;
    if (!image || !body) throw certificateImageNotFound();

    return attachRequestIdHeader(
      new NextResponse(new Uint8Array(body), {
        status: 200,
        headers: {
          "content-type": image.content_type,
          "content-disposition": "inline",
          "x-content-type-options": "nosniff",
          // The browser may keep a copy but must ask each time, so signing out
          // (or losing the permission) ends access straight away.
          "cache-control": "private, no-cache",
        },
      }),
      requestId,
    );
  } catch (error) {
    const safe = toSafeErrorEnvelope(error, requestId);
    return attachRequestIdHeader(
      NextResponse.json(safe.body, { status: safe.status, headers: safe.headers ?? {} }),
      requestId,
    );
  }
}

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
