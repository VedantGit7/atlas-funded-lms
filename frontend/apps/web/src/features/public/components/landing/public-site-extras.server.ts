import { cache } from "react";
import { loadPublicBootstrap } from "../../../../lib/server/bootstrap";
import { serverApi } from "../../../../lib/server-api";

export type PublicSiteExtras = {
  /** The academy runs an affiliate programme (QA review 1 M2). */
  affiliateEnabled: boolean;
  /** The academy's own support address, for the footer's Contact link (M1). */
  supportEmail: string | null;
};

/**
 * What the public site's footer needs beyond the landing copy. A failed read
 * leaves the link out rather than pointing at a page that says "none here".
 */
export const loadPublicSiteExtras = cache(async (): Promise<PublicSiteExtras> => {
  const [affiliate, bootstrap] = await Promise.all([
    serverApi
      .get<{ data: { enabled: boolean } }>("/api/v1/public/affiliates/status")
      .then((response) => response.data.enabled)
      .catch(() => false),
    loadPublicBootstrap().catch(() => null),
  ]);
  return { affiliateEnabled: affiliate, supportEmail: bootstrap?.supportEmail ?? null };
});
