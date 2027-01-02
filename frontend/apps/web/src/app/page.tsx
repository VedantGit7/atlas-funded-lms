import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { PublicSiteShell } from "../components/shells/PublicSiteShell";
import { AtlasPlatformLanding } from "../features/public/components/atlas-landing/AtlasPlatformLanding";
import { resolvePlatformHost } from "../lib/server/platform-host-gate";
import { LearnerShellGate } from "../components/shells/LearnerShellGate";
import { PageGate } from "../components/patterns/PageGate";
import { LearnerDashboardView } from "../features/learner/components/LearnerDashboardView";
import { loadLearnerDashboardData } from "../features/learner/components/dashboard/dashboard-data.server";
import { PublicLandingView } from "../features/public/components/PublicLandingView";
import { publicLandingServerApi } from "../modules/public/public-landing.server-api";
import { hasSignedInViewer } from "../lib/server/viewer-session";
import { loadPublicBootstrap } from "../lib/server/bootstrap";
import { resolveAcademyName } from "../lib/branding/document-title";
import { loadPublicSiteExtras } from "../features/public/components/landing/public-site-extras.server";
import { loadPublicTenantBranding } from "@atlas/tenant-branding";
import { runTenantStateGate } from "@atlas/tenant-gate";
import { ServerApiError, serverApi } from "../lib/server-api";
import { AchievementToastListener } from "../features/gamification/components/AchievementToastListener";

/**
 * Visitors see the academy's own name in the tab, not the members' "Dashboard"
 * title the root layout gives "/" (QA review 1 M7).
 */
export async function generateMetadata(): Promise<Metadata> {
  if (await hasSignedInViewer()) {
    return {};
  }
  const bootstrap = await loadPublicBootstrap().catch(() => null);
  const name = bootstrap ? resolveAcademyName(bootstrap) : null;
  return name ? { title: { absolute: name } } : {};
}

/** Roles that run dedicated consoles and must not land on the learner dashboard. */
const OPERATIONAL_ROLE_KEYS = ["owner", "admin", "instructor", "moderator"] as const;

/** True only for a pure student: present membership without any operational role. */
function isLearnerOnly(roleKeys: readonly string[]): boolean {
  return !roleKeys.some((key) => OPERATIONAL_ROLE_KEYS.includes(key as never));
}

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  // Operational roles (admin/owner/etc.) normally land on the public landing.
  // `?view=learner` is the admin "View as learner" preview entry point: it forces
  // the learner dashboard render for the current member.
  const previewLearner = (await searchParams)["view"] === "learner";

  // Platform plane (e.g. platform.localhost) has no tenant. Serve the Atlas LMS
  // marketing landing here instead of running the tenant gate (which 404s).
  const headerList = await headers();
  if (resolvePlatformHost(headerList.get("host") ?? "")) {
    return <AtlasPlatformLanding />;
  }

  const gate = await runTenantStateGate();

  if (gate.kind === "not_found") {
    notFound();
  }

  if (gate.kind === "unavailable") {
    redirect(`/tenant-unavailable?reason=${gate.reason}`);
  }

  const branding = await loadPublicTenantBranding({
    tenantId: gate.tenant.tenantId,
    requestId: gate.tenant.requestId,
  });

  const publicName = branding.academyName ?? "Academy";
  const requestId = gate.tenant.requestId;

  async function renderPublicLanding(authCta: { label: string; href: string } | null = null) {
    const [landing, extras] = await Promise.all([
      publicLandingServerApi.getLanding("home"),
      loadPublicSiteExtras(),
    ]);

    return (
      <PublicSiteShell
        variant="landing"
        publicName={publicName}
        logoLightUrl={branding.logoLightUrl}
        logoDarkUrl={branding.logoDarkUrl}
      >
        <PublicLandingView
          // An academy that hasn't published its name yet still gets one in the
          // header and footer: the same name as the browser tab.
          landing={{
            ...landing.data,
            publicName: landing.data.publicName ?? branding.academyName ?? null,
          }}
          requestId={requestId}
          authCta={authCta}
          logoUrl={branding.logoLightUrl ?? branding.logoDarkUrl ?? null}
          affiliateEnabled={extras.affiliateEnabled}
          supportEmail={extras.supportEmail}
          glossaryAvailable={extras.glossaryAvailable}
          resultsAvailable={extras.resultsAvailable}
        />
      </PublicSiteShell>
    );
  }

  try {
    type MeDashboardResponse = {
      data: {
        membership: { id: string; roleKeys?: string[] };
        profile: { displayName: string | null } | null;
      };
    };

    const me = await serverApi.get<MeDashboardResponse>("/api/v1/me");

    // Only a pure learner (student) lands on the learner dashboard here. Any
    // operational role (owner/admin/instructor/moderator) gets the public landing,
    // unless the admin explicitly requested the learner preview (`?view=learner`).
    const roleKeys = me.data.membership.roleKeys ?? [];
    if (!isLearnerOnly(roleKeys) && !previewLearner) {
      // Server-resolved session: show Dashboard instead of Sign In (no client flash).
      return await renderPublicLanding({ label: "Dashboard", href: "/admin" });
    }

    const dashboard = await loadLearnerDashboardData(me.data.profile?.displayName ?? null);

    return (
      <LearnerShellGate>
        <AchievementToastListener />
        <PageGate state="ready" title="Dashboard">
          <LearnerDashboardView data={dashboard} />
        </PageGate>
      </LearnerShellGate>
    );
  } catch (error) {
    if (error instanceof ServerApiError && error.status === 401) {
      return renderPublicLanding(null);
    }

    if (error instanceof ServerApiError) {
      return (
        <PublicSiteShell
          publicName={publicName}
          logoLightUrl={branding.logoLightUrl}
          logoDarkUrl={branding.logoDarkUrl}
        >
          <div className="space-y-4">
            <h1>Welcome</h1>
            <p role="alert">Unable to load your dashboard. Request ID: {error.requestId}</p>
            <p className="mt-4">
              <a href="/login">Sign in</a>
            </p>
          </div>
        </PublicSiteShell>
      );
    }

    throw error;
  }
}
