import Link from "next/link";
import type { z } from "zod";
import type { PublicLandingPageSchema } from "@atlas/contracts/domain-branding/schemas/public-landing";
import { DEFAULT_SUBHEADLINE } from "@atlas/contracts/domain-branding/utils/public-landing-projection";
import {
  homePageNotice,
  homePageSectionVisibility,
  resolveHomePage,
  type LegacyHeroCopy,
  type ResolvedHomePage,
} from "./home-page-content";
import { LandingFooter } from "./LandingFooter";
import { DiagnosticSection, ToolsSection } from "./LandingSections";
import { LandingFaq, LandingCtaLink, TenantLandingFrame } from "./LandingInteractive";
import "@/components/theme/fba-theme.css";
import "./fba-landing.css";

type PublicLandingPage = z.infer<typeof PublicLandingPageSchema>;

type TenantPublicLandingProps = {
  landing: PublicLandingPage;
  /** Server-resolved: Dashboard when signed in, otherwise Sign In. */
  authCta?: { label: string; href: string } | null;
  /** The tenant's own logo; without one their initials mark is shown. */
  logoUrl?: string | null;
  /** The academy runs an affiliate programme; otherwise the link is left out. */
  affiliateEnabled?: boolean;
  glossaryAvailable?: boolean;
  /** Approved results exist, so the footer links the results wall. */
  resultsAvailable?: boolean;
  /** The academy's support address, for the footer's Contact link. */
  supportEmail?: string | null;
};

function SectionEyebrow({ children }: { children: string }) {
  return (
    <div className="mb-3.5 text-[11px] font-semibold uppercase tracking-[0.15em] text-[var(--fba-ind-tx)]">
      {children}
    </div>
  );
}

function CheckRow({ children, light }: { children: string; light?: boolean }) {
  return (
    <div className="flex gap-2.5">
      <span
        className={`shrink-0 text-[13px] font-bold ${light ? "text-[var(--fba-gld-b)]" : "text-[var(--fba-grn-tx)]"}`}
      >
        ✓
      </span>
      <span
        className={`text-[13px] leading-[1.4] ${light ? "text-white/75" : "text-[var(--fba-tx2)]"}`}
      >
        {children}
      </span>
    </div>
  );
}

function PricingSection({ pricing }: { pricing: ResolvedHomePage["pricing"] }) {
  return (
    <div
      id="pricing"
      className="border-y border-[var(--fba-bdr)] bg-[var(--fba-bg2)] px-7 py-24 max-[768px]:px-4 max-[768px]:py-16"
    >
      <div className="mx-auto max-w-[1100px]">
        <div className="mb-14 text-center">
          <SectionEyebrow>{pricing.eyebrow}</SectionEyebrow>
          <h2 className="mb-3.5 text-[40px] font-extrabold leading-[1.1] text-[var(--fba-tx)] max-[768px]:text-[32px]">
            {pricing.heading}
          </h2>
          <p className="mx-auto max-w-[480px] text-base leading-[1.7] text-[var(--fba-tx2)]">
            {pricing.intro}
          </p>
        </div>
        <div className="flex items-stretch gap-5 max-[900px]:flex-col">
          {pricing.plans.map((plan, index) =>
            plan.highlighted ? (
              <div
                key={`${plan.name}-${index}`}
                className="relative flex flex-1 flex-col rounded-2xl border-2 border-[var(--fba-panel)] bg-[var(--fba-panel)] p-8"
              >
                {plan.highlightLabel ? (
                  <div className="absolute -top-3.5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-[40px] bg-[var(--fba-gld)] px-3.5 py-[5px] text-[10px] font-bold uppercase tracking-[0.08em] text-[var(--fba-on-gld)]">
                    {plan.highlightLabel}
                  </div>
                ) : null}
                <div className="mb-4 text-[11px] font-semibold uppercase tracking-[0.12em] text-white/70">
                  {plan.name}
                </div>
                <div className="mb-1.5 flex items-baseline gap-1.5">
                  <div className="text-[38px] font-extrabold leading-none text-white">
                    {plan.price}
                  </div>
                  {plan.period ? (
                    <div className="text-[15px] font-medium text-white/70">{plan.period}</div>
                  ) : null}
                </div>
                <div className="mb-7 min-h-[1lh] text-[13px] text-white/70">{plan.note ?? ""}</div>
                <Link
                  href={plan.buttonHref}
                  className="mb-7 block rounded-[9px] bg-white py-3.5 text-center text-[13px] font-bold text-[var(--fba-ind)] no-underline transition-colors hover:opacity-90"
                >
                  {plan.buttonLabel}
                </Link>
                <div className="mb-6 h-px bg-white/15" />
                <div className="flex flex-1 flex-col gap-[13px]">
                  {plan.features.map((feature) => (
                    <CheckRow key={feature} light>
                      {feature}
                    </CheckRow>
                  ))}
                </div>
              </div>
            ) : (
              <div
                key={`${plan.name}-${index}`}
                className="flex flex-1 flex-col rounded-2xl border-[1.5px] border-[var(--fba-bdr)] bg-[var(--fba-surf)] p-8"
              >
                <div className="mb-4 text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--fba-tx3)]">
                  {plan.name}
                </div>
                <div className="mb-1.5 flex items-baseline gap-1.5">
                  <div className="text-[38px] font-extrabold leading-none text-[var(--fba-tx)]">
                    {plan.price}
                  </div>
                  {plan.period ? (
                    <div className="text-[15px] font-medium text-[var(--fba-tx3)]">
                      {plan.period}
                    </div>
                  ) : null}
                </div>
                <div className="mb-7 min-h-[1lh] text-[13px] text-[var(--fba-tx3)]">
                  {plan.note ?? ""}
                </div>
                <Link
                  href={plan.buttonHref}
                  className="mb-7 block rounded-[9px] bg-[var(--fba-tx)] py-3.5 text-center text-[13px] font-bold text-[var(--fba-bg)] no-underline transition-opacity hover:opacity-90"
                >
                  {plan.buttonLabel}
                </Link>
                <div className="mb-6 h-px bg-[var(--fba-bdr)]" />
                <div className="flex flex-1 flex-col gap-[13px]">
                  {plan.features.map((feature) => (
                    <CheckRow key={feature}>{feature}</CheckRow>
                  ))}
                </div>
              </div>
            ),
          )}
        </div>
      </div>
    </div>
  );
}

/** `**words**` in the trust line are shown in bold, in the accent colour. */
function TrustLine({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g).filter(Boolean);
  return (
    <>
      {parts.map((part, index) =>
        part.startsWith("**") && part.endsWith("**") ? (
          <span key={index} className="font-bold text-[var(--fba-ind-tx)]">
            {part.slice(2, -2)}
          </span>
        ) : (
          <span key={index}>{part}</span>
        ),
      )}
    </>
  );
}

const DEFAULT_PRIMARY_CTA = { label: "Start diagnostic", href: "/diagnostic" };

/**
 * A headline, sub-headline or main button written on the old Branding page.
 * The API fills in the academy's name (or "Welcome"), a generic line and a
 * "Start diagnostic" button when nothing was written; those are not the
 * academy's own words, so the home page's built-in words win over them (M6).
 */
function legacyHeroCopy(landing: PublicLandingPage): LegacyHeroCopy {
  const headline = landing.headline.trim();
  const customHeadline =
    headline !== "" && headline !== (landing.publicName ?? "Welcome") && headline !== "Welcome";
  const subheadline = landing.subheadline?.trim() ?? "";
  const customSubheadline = subheadline !== "" && landing.subheadline !== DEFAULT_SUBHEADLINE;
  const customCta =
    landing.primaryCta.label !== DEFAULT_PRIMARY_CTA.label ||
    landing.primaryCta.href !== DEFAULT_PRIMARY_CTA.href;
  return {
    headline: customHeadline ? headline : null,
    subheadline: customSubheadline ? subheadline : null,
    primaryLabel: customCta ? landing.primaryCta.label : null,
    primaryHref: customCta ? landing.primaryCta.href : null,
  };
}

export function TenantPublicLanding({
  landing,
  authCta = null,
  logoUrl = null,
  affiliateEnabled = false,
  glossaryAvailable = false,
  resultsAvailable = false,
  supportEmail = null,
}: TenantPublicLandingProps) {
  // Neutral fallback: this component is the public landing for every tenant
  // (see PublicLandingView), not just tenant #1.
  const footerBrandName = landing.publicName?.trim() ?? "Academy";
  // Every diagnostic call to action fails until the academy publishes a
  // diagnostic assessment, so without one they lead to sign-up instead and the
  // diagnostic section is left out.
  const diagnosticAvailable = landing.diagnosticAvailable === true;
  const page = resolveHomePage(landing.homePage, diagnosticAvailable, legacyHeroCopy(landing));
  const sections = homePageSectionVisibility(page);
  const { hero } = page;

  return (
    <TenantLandingFrame
      publicName={landing.publicName}
      authCta={authCta}
      logoUrl={logoUrl}
      diagnosticAvailable={diagnosticAvailable}
      sections={sections}
      notice={homePageNotice(page)}
    >
      {/* Hero */}
      <div
        id="hero"
        className="px-7 pb-[76px] pt-[84px] text-center max-[768px]:px-4 max-[768px]:pt-16"
      >
        <div className="mx-auto max-w-[720px]">
          <div className="mb-[30px] inline-flex items-center gap-2 rounded-[40px] border border-[var(--fba-gld-b)] bg-[var(--fba-gld-l)] px-4 py-[7px]">
            <div className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--fba-amb-tx)]" />
            <span className="text-[11px] font-medium text-[var(--fba-gld-tx)]">{hero.badge}</span>
          </div>
          <h1 className="mb-[26px] text-[58px] font-extrabold leading-[1.06] text-balance text-[var(--fba-tx)] max-[768px]:text-[40px]">
            <span className="block">{hero.headline}</span>
            {hero.headlineAccent ? (
              <span className="block text-[var(--fba-ind-tx)]">{hero.headlineAccent}</span>
            ) : null}
          </h1>
          <p className="mx-auto mb-[38px] max-w-[540px] text-[17px] leading-[1.75] text-pretty text-[var(--fba-tx2)]">
            {hero.subheadline}
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <LandingCtaLink
              href={hero.primaryHref}
              source="hero_primary_cta"
              className="rounded-[10px] bg-[var(--fba-ind)] px-[30px] py-[17px] text-sm font-bold text-white no-underline transition-colors hover:bg-[var(--fba-ind-d)]"
            >
              {hero.primaryLabel}
            </LandingCtaLink>
            <Link
              href={hero.secondaryHref}
              className="rounded-[10px] border-[1.5px] border-[var(--fba-bdr2)] bg-[var(--fba-surf)] px-[30px] py-[17px] text-sm font-semibold text-[var(--fba-tx)] no-underline transition-colors hover:border-[var(--fba-tx3)] hover:bg-[var(--fba-bg2)]"
            >
              {hero.secondaryLabel}
            </Link>
          </div>
          <div className="mt-5 text-xs text-[var(--fba-tx3)]">
            <TrustLine text={hero.trustLine} />
          </div>
        </div>
      </div>

      {/* Stats */}
      {page.stats.visible && page.stats.items.length > 0 ? (
        <div className="border-y border-[var(--fba-bdr)] bg-[var(--fba-bg2)]">
          <div className="mx-auto flex max-w-[1100px] px-7 max-[768px]:grid max-[768px]:grid-cols-2 max-[768px]:px-4">
            {page.stats.items.map((stat, i) => {
              // Second figure in the accent colour, fourth in gold, as designed.
              const valueColor =
                i === 1
                  ? "text-[var(--fba-ind-tx)]"
                  : i === 3
                    ? "text-[var(--fba-gld-tx)]"
                    : "text-[var(--fba-tx)]";
              return (
                <div
                  key={`${stat.label}-${i}`}
                  className={`flex-1 px-4 py-[30px] text-center max-[768px]:border-0 ${
                    i < page.stats.items.length - 1
                      ? "border-r border-[var(--fba-bdr)] max-[768px]:border-r-0"
                      : ""
                  }`}
                >
                  <div className={`text-[34px] font-extrabold leading-none ${valueColor}`}>
                    {stat.value}
                  </div>
                  <div className="mt-[7px] text-xs font-medium tracking-[0.01em] text-[var(--fba-tx3)]">
                    {stat.label}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* How It Works */}
      {sections.howItWorks ? (
        <div id="how" className="px-7 py-24 max-[768px]:px-4 max-[768px]:py-16">
          <div className="mx-auto max-w-[1100px]">
            <div className="mb-14 text-center">
              <SectionEyebrow>{page.howItWorks.eyebrow}</SectionEyebrow>
              <h2 className="mb-3.5 text-[40px] font-extrabold leading-[1.1] text-[var(--fba-tx)] max-[768px]:text-[32px]">
                {page.howItWorks.heading}
              </h2>
              <p className="mx-auto max-w-[500px] text-base leading-[1.7] text-[var(--fba-tx2)]">
                {page.howItWorks.intro}
              </p>
            </div>
            <div className="flex gap-6 max-[900px]:flex-col">
              {page.howItWorks.steps.map((item, index) => (
                <div
                  key={`${item.title}-${index}`}
                  className="flex-1 rounded-[14px] border-[1.5px] border-[var(--fba-bdr)] bg-[var(--fba-surf)] p-[34px_28px] transition-[box-shadow,transform,border-color] hover:-translate-y-0.5 hover:border-[var(--fba-bdr2)] hover:shadow-[0_6px_24px_rgba(0,0,0,0.06)]"
                >
                  <div className="mb-[22px] text-[52px] font-extrabold leading-none text-[var(--fba-gld-num)]">
                    {String(index + 1).padStart(2, "0")}
                  </div>
                  <div className="mb-3 text-lg font-bold leading-[1.25] text-[var(--fba-tx)]">
                    {item.title}
                  </div>
                  <p className="mb-[22px] text-sm leading-[1.75] text-[var(--fba-tx2)]">
                    {item.body}
                  </p>
                  {item.linkLabel && item.linkHref ? (
                    <a
                      href={item.linkHref}
                      className="text-[13px] font-semibold text-[var(--fba-ind-tx)] no-underline transition-colors hover:text-[var(--fba-ind-d)]"
                    >
                      {item.linkLabel}
                    </a>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      {page.diagnostic.visible ? <DiagnosticSection section={page.diagnostic} /> : null}
      {page.tools.visible ? <ToolsSection section={page.tools} /> : null}

      {sections.pricing ? <PricingSection pricing={page.pricing} /> : null}

      {/* Testimonials */}
      {page.testimonials.visible && page.testimonials.items.length > 0 ? (
        <div className="px-7 py-24 max-[768px]:px-4 max-[768px]:py-16">
          <div className="mx-auto max-w-[1100px]">
            <div className="mb-14 text-center">
              <SectionEyebrow>{page.testimonials.eyebrow}</SectionEyebrow>
              <h2 className="m-0 text-[40px] font-extrabold leading-[1.1] text-[var(--fba-tx)] max-[768px]:text-[32px]">
                {page.testimonials.heading}
              </h2>
            </div>
            <div className="flex flex-wrap gap-5 max-[900px]:flex-col">
              {page.testimonials.items.map((t, index) => (
                <div
                  key={`${t.name}-${index}`}
                  className="min-w-[280px] flex-1 rounded-2xl border-[1.5px] border-[var(--fba-bdr)] bg-[var(--fba-surf)] p-[30px] transition-[box-shadow,transform] hover:-translate-y-0.5 hover:shadow-[0_6px_24px_rgba(0,0,0,0.06)] max-[900px]:min-w-0"
                >
                  <div className="mb-4 text-sm font-bold tracking-[0.04em] text-[var(--fba-gld-tx)]">
                    ★★★★★
                  </div>
                  <p className="mb-[22px] text-sm leading-[1.8] text-[var(--fba-tx2)]">
                    &ldquo;{t.quote}&rdquo;
                  </p>
                  <div className="flex items-end justify-between">
                    <div>
                      <div className="text-[13px] font-bold text-[var(--fba-tx)]">{t.name}</div>
                      {t.detail ? (
                        <div className="mt-[5px] text-[11px] text-[var(--fba-tx3)]">{t.detail}</div>
                      ) : null}
                    </div>
                    {t.badge ? (
                      <div className="rounded-md bg-[var(--fba-ind-l)] px-2.5 py-[5px]">
                        <div className="text-[10px] font-semibold text-[var(--fba-ind-tx)]">
                          {t.badge}
                        </div>
                      </div>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      {/* Who It's For */}
      {sections.whoItsFor ? (
        <div
          id="about"
          className="border-y border-[var(--fba-bdr)] bg-[var(--fba-bg2)] px-7 py-24 max-[768px]:px-4 max-[768px]:py-16"
        >
          <div className="mx-auto max-w-[1100px]">
            <div className="mb-14 text-center">
              <SectionEyebrow>{page.whoItsFor.eyebrow}</SectionEyebrow>
              <h2 className="mb-3.5 text-[40px] font-extrabold leading-[1.1] text-[var(--fba-tx)] max-[768px]:text-[32px]">
                {page.whoItsFor.heading}
              </h2>
              <p className="mx-auto max-w-[500px] text-base leading-[1.7] text-[var(--fba-tx2)]">
                {page.whoItsFor.intro}
              </p>
            </div>
            <div className="flex gap-5 max-[900px]:flex-col">
              {page.whoItsFor.items.map((item, index) => (
                <div
                  key={`${item.title}-${index}`}
                  className="flex-1 rounded-2xl border-[1.5px] border-[var(--fba-bdr)] bg-[var(--fba-surf)] p-[30px_26px] transition-[box-shadow,border-color] hover:border-[var(--fba-bdr2)] hover:shadow-[0_6px_24px_rgba(0,0,0,0.06)]"
                >
                  <div className="mb-[18px] text-[36px] font-extrabold leading-none text-[var(--fba-ind-num)]">
                    {String(index + 1).padStart(2, "0")}
                  </div>
                  <div className="mb-3 text-[17px] font-bold leading-[1.25] text-[var(--fba-tx)]">
                    {item.title}
                  </div>
                  <p className="m-0 text-[13px] leading-[1.75] text-[var(--fba-tx2)]">
                    {item.body}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      {sections.faq ? <LandingFaq faq={page.faq} /> : null}

      {/* Final CTA */}
      {page.finalCta.visible ? (
        <div className="bg-[var(--fba-panel)] px-7 py-[88px] text-center max-[768px]:px-4 max-[768px]:py-16">
          <div className="mx-auto max-w-[620px]">
            <div className="mb-[18px] text-[11px] font-semibold uppercase tracking-[0.15em] text-white/60">
              {page.finalCta.eyebrow}
            </div>
            <h2 className="mb-5 text-[44px] font-extrabold leading-[1.08] text-balance text-white max-[768px]:text-[32px]">
              {page.finalCta.heading}
            </h2>
            <p className="mx-auto mb-[38px] max-w-[460px] text-base leading-[1.75] text-white/70">
              {page.finalCta.body}
            </p>
            <LandingCtaLink
              href={page.finalCta.buttonHref}
              source="final_cta"
              className="inline-flex items-center gap-2 rounded-[11px] bg-white px-9 py-[18px] text-[15px] font-bold text-[var(--fba-ind)] no-underline transition-colors hover:opacity-90"
            >
              {page.finalCta.buttonLabel}
            </LandingCtaLink>
            {page.finalCta.note ? (
              <div className="mt-3.5 text-xs text-white/70">{page.finalCta.note}</div>
            ) : null}
          </div>
        </div>
      ) : null}

      <LandingFooter
        brandName={footerBrandName}
        footerText={landing.footerText ?? null}
        logoUrl={logoUrl}
        diagnosticAvailable={diagnosticAvailable}
        affiliateEnabled={affiliateEnabled}
        glossaryAvailable={glossaryAvailable}
        resultsAvailable={resultsAvailable}
        supportEmail={supportEmail}
        sections={sections}
      />
    </TenantLandingFrame>
  );
}
