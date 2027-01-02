import type { ReactNode } from "react";
import { PublicSiteShell } from "../../../../components/shells/PublicSiteShell";
import { loadPublicTenantBranding } from "@atlas/tenant-branding";
import { runTenantStateGate } from "@atlas/tenant-gate";
import { notFound, redirect } from "next/navigation";
import { publicLandingServerApi } from "../../../../modules/public/public-landing.server-api";
import { hasSignedInViewer } from "../../../../lib/server/viewer-session";
import { LandingFooter } from "./LandingFooter";
import { TenantLandingFrame } from "./LandingInteractive";
import { loadPublicSiteExtras } from "./public-site-extras.server";
import {
  DEFAULT_SECTION_VISIBILITY,
  homePageNotice,
  homePageSectionVisibility,
  resolveHomePage,
} from "./home-page-content";
import "@/components/theme/fba-theme.css";
import "./fba-landing.css";

/**
 * The public site's header and footer around a page that isn't the homepage:
 * the course catalogue and the free tools, for visitors (QA review 1 M3, D4).
 * Section links in the header open the homepage.
 */
export async function PublicMarketingFrame({ children }: { children: ReactNode }) {
  const gate = await runTenantStateGate();
  if (gate.kind === "not_found") {
    notFound();
  }
  if (gate.kind === "unavailable") {
    redirect(`/tenant-unavailable?reason=${gate.reason}`);
  }

  const [branding, landing, extras, signedIn] = await Promise.all([
    loadPublicTenantBranding({
      tenantId: gate.tenant.tenantId,
      requestId: gate.tenant.requestId,
    }),
    publicLandingServerApi
      .getLanding("home")
      .then((response) => response.data)
      .catch(() => null),
    loadPublicSiteExtras(),
    hasSignedInViewer(),
  ]);

  // The same name the homepage's header and footer use.
  const publicName = landing?.publicName ?? branding.academyName ?? null;
  const logoUrl = branding.logoLightUrl ?? branding.logoDarkUrl ?? null;
  const diagnosticAvailable = landing?.diagnosticAvailable === true;
  // The header and footer link only to home page sections that are on.
  const page = landing ? resolveHomePage(landing.homePage, diagnosticAvailable) : null;
  const sections = page ? homePageSectionVisibility(page) : DEFAULT_SECTION_VISIBILITY;

  return (
    <PublicSiteShell
      variant="landing"
      publicName={publicName ?? "Academy"}
      logoLightUrl={branding.logoLightUrl}
      logoDarkUrl={branding.logoDarkUrl}
    >
      <TenantLandingFrame
        publicName={publicName}
        authCta={signedIn ? { label: "Dashboard", href: "/" } : null}
        logoUrl={logoUrl}
        diagnosticAvailable={diagnosticAvailable}
        onHome={false}
        sections={sections}
        notice={page ? homePageNotice(page) : null}
      >
        {children}
        <LandingFooter
          brandName={publicName?.trim() || "Academy"}
          footerText={landing?.footerText ?? null}
          logoUrl={logoUrl}
          diagnosticAvailable={diagnosticAvailable}
          affiliateEnabled={extras.affiliateEnabled}
          supportEmail={extras.supportEmail}
          glossaryAvailable={extras.glossaryAvailable}
          resultsAvailable={extras.resultsAvailable}
          sections={sections}
        />
      </TenantLandingFrame>
    </PublicSiteShell>
  );
}
