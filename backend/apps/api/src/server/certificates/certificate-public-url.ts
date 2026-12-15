import type { TenantTx } from "@atlas/db";

function trimmedEnvOrigin(name: string): string | null {
  return process.env[name]?.trim().replace(/\/+$/, "") || null;
}

/** Development hostnames, which have no TLS certificate. */
function isDevelopmentHostname(hostname: string): boolean {
  return hostname === "localhost" || hostname.endsWith(".localhost") || hostname.endsWith(".test");
}

/**
 * The academy's own web address, e.g. "https://academy.example.com". A QR code
 * is scanned away from the site, so a certificate has to carry the whole
 * address: a bare "/verify/..." path opens nothing.
 *
 * The academy's active primary domain comes first; the two settings are the
 * platform's defaults for an academy without one. Null when nothing is known.
 */
export async function resolveCertificateOrigin(
  tx: TenantTx,
  tenantId: string,
): Promise<string | null> {
  const rows = await tx.$queryRaw<Array<{ hostname: string }>>`
    select hostname
    from tenant_domains
    where tenant_id = ${tenantId}::uuid
      and status = 'ACTIVE'
      and deleted_at is null
    order by is_primary desc, created_at asc
    limit 1
  `;
  return certificateOriginFor(rows[0]?.hostname);
}

/** The address for an academy's host name, or the platform's default without one. */
export function certificateOriginFor(host: string | null | undefined): string | null {
  const hostname = host?.toLowerCase();
  if (hostname) {
    return `${isDevelopmentHostname(hostname) ? "http" : "https"}://${hostname}`;
  }
  return trimmedEnvOrigin("CERTIFICATE_PUBLIC_BASE_URL") ?? trimmedEnvOrigin("PUBLIC_SITE_URL");
}

/** The page that proves a certificate is real. */
export function certificateVerificationUrl(origin: string | null, credentialId: string): string {
  return `${origin ?? ""}/verify/${encodeURIComponent(credentialId)}`;
}
