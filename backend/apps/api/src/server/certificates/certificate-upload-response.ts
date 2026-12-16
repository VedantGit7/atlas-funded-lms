import { enforceIngressRateLimit } from "@atlas/api/rate-limit";
import { NextResponse, type NextRequest } from "next/server";
import {
  authenticateTenantRequest,
  enforceTenantRouteRateLimit,
  runProtectedTenantRouteHandler,
  toSafeErrorEnvelope,
} from "@atlas/api";
import { getOrCreateRequestId } from "@atlas/core/request/request-id";
import type { TenantTx } from "@atlas/db";
import { attachRequestIdHeader } from "@atlas/observability";
import { withTenantTx } from "@atlas/db/with-tenant-tx";
import { requireActiveMembership } from "@atlas/membership";
import {
  readCertificateImage,
  type CertificateImageRow,
} from "@atlas/storage/certificate-image.service";
import type { listCertificateTemplatesMetadata } from "./certificate.route-metadata";

/**
 * A file uploaded for this academy's certificate designs: a picture or a font.
 * The bytes come through the API rather than a redirect to storage, so the
 * design canvas can draw them and the address in the design never expires.
 */
export async function serveCertificateUpload(args: {
  req: NextRequest;
  /** The requested file, or null when the address is not a file id. */
  id: string | null;
  metadata: typeof listCertificateTemplatesMetadata;
  list: (tx: TenantTx, ids: readonly string[]) => Promise<CertificateImageRow[]>;
  notFound: () => Error;
}) {
  const { req, metadata } = args;
  const requestId = getOrCreateRequestId(req.headers);
  try {
    await enforceIngressRateLimit({ req, plane: "tenant", requestId });
    const { id } = args;
    if (!id) throw args.notFound();

    const { sessionUser, tenant, principal } = await authenticateTenantRequest(req);
    await enforceTenantRouteRateLimit({
      tenantId: tenant.tenantId,
      principalId: principal.id,
      metadata,
      requestId,
    });

    const [file] = await withTenantTx(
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
          metadata,
          params: { id },
          input: {},
          handler: async ({ tx }) => args.list(tx, [id]),
        });
      },
    );
    // Object storage only after the transaction has returned its connection.
    const body = file ? await readCertificateImage(file) : null;
    if (!file || !body) throw args.notFound();

    return attachRequestIdHeader(
      new NextResponse(new Uint8Array(body), {
        status: 200,
        headers: {
          "content-type": file.content_type,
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
