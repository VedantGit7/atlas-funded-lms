import type { z } from "zod";
import type { PublicLandingPageSchema } from "@atlas/contracts/domain-branding/schemas/public-landing";
import { TenantPublicLanding } from "./landing/TenantPublicLanding";
import { LandingVisitAttribution } from "../../../components/attribution/LandingVisitAttribution";

type PublicLandingPage = z.infer<typeof PublicLandingPageSchema>;

export type LandingAuthCta = {
  label: string;
  href: string;
};

type PublicLandingViewProps = {
  landing: PublicLandingPage;
  requestId: string;
  /** When set, nav shows this instead of Sign In (server-resolved session). */
  authCta?: LandingAuthCta | null;
  /** The tenant's own logo; without one the nav shows their initials mark. */
  logoUrl?: string | null;
  affiliateEnabled?: boolean;
  supportEmail?: string | null;
  /** The footer links the glossary only once it has published terms. */
  glossaryAvailable?: boolean;
  /** The footer links the results wall only once it has approved results. */
  resultsAvailable?: boolean;
};

export function PublicLandingView({
  landing,
  authCta = null,
  logoUrl = null,
  affiliateEnabled = false,
  supportEmail = null,
  glossaryAvailable = false,
  resultsAvailable = false,
}: PublicLandingViewProps) {
  return (
    <>
      <LandingVisitAttribution />
      <TenantPublicLanding
        landing={landing}
        authCta={authCta}
        logoUrl={logoUrl}
        affiliateEnabled={affiliateEnabled}
        supportEmail={supportEmail}
        glossaryAvailable={glossaryAvailable}
        resultsAvailable={resultsAvailable}
      />
    </>
  );
}
