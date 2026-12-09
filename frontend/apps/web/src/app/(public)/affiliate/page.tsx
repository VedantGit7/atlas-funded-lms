import { notFound } from "next/navigation";
import { PublicAffiliatePage } from "../../../features/public/components/affiliate/PublicAffiliatePage";
import { loadPublicSiteExtras } from "../../../features/public/components/landing/public-site-extras.server";

export const dynamic = "force-dynamic";

/**
 * Only while the academy runs an affiliate programme: the page used to say
 * "this academy runs none", linked from every footer (QA review 1 M2).
 */
export default async function PublicAffiliateRoutePage() {
  const { affiliateEnabled } = await loadPublicSiteExtras();
  if (!affiliateEnabled) {
    notFound();
  }
  return <PublicAffiliatePage />;
}
