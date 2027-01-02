import { cache } from "react";
import { loadPublicBootstrap } from "../../../../lib/server/bootstrap";
import { serverApi } from "../../../../lib/server-api";

export type PublicSiteExtras = {
  /** The academy runs an affiliate programme (QA review 1 M2). */
  affiliateEnabled: boolean;
  /** The academy's own support address, for the footer's Contact link (M1). */
  supportEmail: string | null;
  /** The academy has published glossary terms, so the footer links the glossary. */
  glossaryAvailable: boolean;
  /** The results wall has approved results, so the footer links it. */
  resultsAvailable: boolean;
};

/**
 * What the public site's footer needs beyond the landing copy. A failed read
 * leaves the link out rather than pointing at a page that says "none here".
 */
export const loadPublicSiteExtras = cache(async (): Promise<PublicSiteExtras> => {
  const [affiliate, bootstrap, glossary, results] = await Promise.all([
    serverApi
      .get<{ data: { enabled: boolean } }>("/api/v1/public/affiliates/status")
      .then((response) => response.data.enabled)
      .catch(() => false),
    loadPublicBootstrap().catch(() => null),
    serverApi
      .get<{ data: { items: unknown[] } }>("/api/v1/public/glossary")
      .then((response) => response.data.items.length > 0)
      .catch(() => false),
    serverApi
      .get<{ data: { items: unknown[] } }>("/api/v1/public/results-wall")
      .then((response) => response.data.items.length > 0)
      .catch(() => false),
  ]);
  return {
    affiliateEnabled: affiliate,
    supportEmail: bootstrap?.supportEmail ?? null,
    glossaryAvailable: glossary,
    resultsAvailable: results,
  };
});
