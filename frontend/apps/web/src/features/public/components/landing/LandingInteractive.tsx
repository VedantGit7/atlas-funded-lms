"use client";

import Link from "next/link";
import { useCallback, useState, type ComponentProps, type ReactNode } from "react";
import { Menu, X } from "lucide-react";
import { TenantBrandMark } from "@/components/patterns/TenantBrandMark";
import type { ResolvedHomePage } from "./home-page-content";
import { DEFAULT_SECTION_VISIBILITY, type HomePageSectionVisibility } from "./home-page-sections";
import { captureLandingCtaClick } from "./landing-analytics";
import { FbaDarkModeButton } from "@/components/theme/FbaDarkModeButton";
import "./fba-landing.css";
import { useFbaTheme } from "@/components/theme/use-fba-theme";

export type LandingNotice = { text: string; linkLabel: string; linkHref: string };

/** The line above the header (Admin › Branding › Home Page › Notice bar). */
function LandingNoticeBar({ notice }: { notice: LandingNotice }) {
  const internal = notice.linkHref.startsWith("/") || notice.linkHref.startsWith("#");
  const linkClassName =
    "ml-1.5 font-semibold text-[var(--fba-ind-tx)] underline underline-offset-2 hover:no-underline";
  return (
    <div
      role="note"
      className="border-b border-[var(--fba-bdr)] bg-[var(--fba-bg2)] px-4 py-2 text-center text-[12.5px] leading-[1.5] text-[var(--fba-tx2)]"
    >
      {notice.text}
      {notice.linkLabel && notice.linkHref ? (
        internal ? (
          <Link href={notice.linkHref} className={linkClassName}>
            {notice.linkLabel}
          </Link>
        ) : (
          <a href={notice.linkHref} className={linkClassName} rel="noopener noreferrer">
            {notice.linkLabel}
          </a>
        )
      ) : null}
    </div>
  );
}

export function TenantLandingFrame({
  children,
  notice = null,
  publicName,
  authCta,
  logoUrl,
  diagnosticAvailable = false,
  onHome = true,
  sections = DEFAULT_SECTION_VISIBILITY,
}: {
  publicName: string | null;
  authCta: { label: string; href: string } | null;
  logoUrl: string | null;
  /** Whether the academy has a published diagnostic to link to. */
  diagnosticAvailable?: boolean;
  /** False on the catalogue and tool pages: section links open the homepage. */
  onHome?: boolean;
  /** Which home page sections are on, so the menu only links to ones that exist. */
  sections?: HomePageSectionVisibility;
  /** The notice bar's words, or null when it's off. */
  notice?: LandingNotice | null;
  children: ReactNode;
}) {
  const { darkMode, toggleDark } = useFbaTheme();
  return (
    <div className={`fba-scope fba-landing font-plus-jakarta-sans ${darkMode ? "fba-dark" : ""}`}>
      {notice ? <LandingNoticeBar notice={notice} /> : null}
      <LandingNav
        darkMode={darkMode}
        onToggleDark={toggleDark}
        publicName={publicName}
        authCta={authCta}
        logoUrl={logoUrl}
        diagnosticAvailable={diagnosticAvailable}
        onHome={onHome}
        sections={sections}
      />
      {children}
    </div>
  );
}

export function LandingCtaLink({
  source,
  children,
  ...props
}: ComponentProps<typeof Link> & { source: string }) {
  return (
    <Link
      {...props}
      onClick={() => {
        captureLandingCtaClick(source);
      }}
    >
      {children}
    </Link>
  );
}

export function LandingFaq({ faq }: { faq: ResolvedHomePage["faq"] }) {
  const [openFaq, setOpenFaq] = useState<number | null>(null);
  const faqs = faq.items.map((item) => ({ q: item.question, a: item.answer }));

  const handleFaqClick = useCallback((index: number) => {
    setOpenFaq((current) => (current === index ? null : index));
  }, []);

  return (
    <div id="faq" className="px-7 py-24 max-[768px]:px-4 max-[768px]:py-16">
      <div className="mx-auto max-w-[720px]">
        <div className="mb-[52px] text-center">
          <div className="mb-3.5 text-[11px] font-semibold uppercase tracking-[0.15em] text-[var(--fba-ind-tx)]">
            {faq.eyebrow}
          </div>
          <h2 className="m-0 text-[40px] font-extrabold leading-[1.1] text-[var(--fba-tx)] max-[768px]:text-[32px]">
            {faq.heading}
          </h2>
        </div>
        <div className="overflow-hidden rounded-2xl border-[1.5px] border-[var(--fba-bdr)]">
          {faqs.map((entry, index) => {
            const isOpen = openFaq === index;
            return (
              <div
                key={`${entry.q}-${index}`}
                className="border-b border-[var(--fba-bdr)] last:border-b-0"
              >
                <button
                  type="button"
                  onClick={() => {
                    handleFaqClick(index);
                  }}
                  className="flex w-full cursor-pointer items-center justify-between gap-4 bg-[var(--fba-surf)] px-[26px] py-[22px] text-left transition-colors hover:bg-[var(--fba-bg2)]"
                  aria-expanded={isOpen}
                >
                  <div className="text-sm font-semibold leading-[1.45] text-[var(--fba-tx)]">
                    {entry.q}
                  </div>
                  <div
                    className={`w-5 shrink-0 text-center text-[22px] font-light leading-none ${
                      isOpen ? "text-[var(--fba-ind-tx)]" : "text-[var(--fba-tx3)]"
                    }`}
                    aria-hidden
                  >
                    {isOpen ? "−" : "+"}
                  </div>
                </button>
                <div
                  className="overflow-hidden transition-[max-height,opacity,padding] duration-[380ms] ease-[cubic-bezier(0.4,0,0.2,1)]"
                  style={{
                    maxHeight: isOpen ? "320px" : "0px",
                    opacity: isOpen ? 1 : 0,
                    paddingLeft: "26px",
                    paddingRight: "26px",
                    paddingBottom: isOpen ? "22px" : "0px",
                  }}
                >
                  <div className="text-sm leading-[1.8] text-[var(--fba-tx2)]">{entry.a}</div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function LandingNav({
  darkMode,
  onToggleDark,
  publicName,
  authCta = null,
  logoUrl = null,
  diagnosticAvailable = false,
  onHome = true,
  sections = DEFAULT_SECTION_VISIBILITY,
}: {
  darkMode: boolean;
  onToggleDark: () => void;
  publicName?: string | null;
  /** When present, replaces Sign In (resolved on the server from the session). */
  authCta?: { label: string; href: string } | null;
  /** The tenant's own logo; without one their initials mark is shown. */
  logoUrl?: string | null;
  /** Without a published diagnostic, "Start Free" leads to sign-up instead. */
  diagnosticAvailable?: boolean;
  /** On the homepage section links scroll; elsewhere they open the homepage. */
  onHome?: boolean;
  /** Home page sections that are on; links to switched-off ones are left out. */
  sections?: HomePageSectionVisibility;
}) {
  // Neutral fallback: this nav renders every tenant's public landing, so a
  // "FundedBeyond" default put tenant #1's name on every academy's home page.
  //
  // The " Academy" suffix below is split out only so it can be de-emphasised
  // typographically for names that already end in it ("FundedBeyond" +
  // "Academy"). It used to be appended unconditionally, which rendered
  // "Academy Academy" for a tenant with no publicName, and would have made
  // "Northwind Institute" read "Northwind Institute Academy".
  const fullName = publicName?.trim() || "Academy";
  // A name that is only "Academy" has no suffix to split off.
  const nameWithoutSuffix = fullName.replace(/\s*Academy\s*$/i, "");
  const hasAcademySuffix = nameWithoutSuffix !== "" && nameWithoutSuffix !== fullName;
  const brandName = hasAcademySuffix ? nameWithoutSuffix : fullName;
  const [menuOpen, setMenuOpen] = useState(false);

  // Section links scroll on the homepage; Courses and Free Tools are pages.
  const navLinks: Array<{ label: string; href: string; sectionId?: string }> = [
    ...(sections.howItWorks ? [{ label: "How It Works", href: "/#how", sectionId: "how" }] : []),
    ...(diagnosticAvailable && sections.diagnostic
      ? [{ label: "Diagnostic", href: "/#diagnostic", sectionId: "diagnostic" }]
      : []),
    { label: "Courses", href: "/courses" },
    { label: "Free Tools", href: "/tools" },
    ...(sections.pricing ? [{ label: "Pricing", href: "/#pricing", sectionId: "pricing" }] : []),
    ...(sections.faq ? [{ label: "FAQ", href: "/#faq", sectionId: "faq" }] : []),
  ];

  const handleNavClick = useCallback(
    (event: React.MouseEvent<HTMLAnchorElement>, targetId: string | undefined) => {
      setMenuOpen(false);
      if (!onHome || !targetId) return;
      const target = document.getElementById(targetId);
      if (!target) return;
      event.preventDefault();
      const navHeight = 62;
      const top = target.getBoundingClientRect().top + window.scrollY - navHeight;
      const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      window.scrollTo({ top, behavior: prefersReducedMotion ? "auto" : "smooth" });
    },
    [onHome],
  );

  const primaryAuthHref = authCta?.href ?? "/login";
  const primaryAuthLabel = authCta?.label ?? "Sign In";
  const startHref = diagnosticAvailable ? "/diagnostic" : "/signup";
  const linkHref = (link: { href: string; sectionId?: string }) =>
    onHome && link.sectionId ? `#${link.sectionId}` : link.href;

  return (
    <div className="sticky top-0 z-[100] border-b border-[var(--fba-bdr)] bg-[var(--fba-nav-bg)] backdrop-blur-[8px]">
      {/* On a phone the brand gives way to the buttons: it drops "Academy" and,
          for a long name, truncates, so the bar never scrolls sideways. */}
      <div className="mx-auto flex h-[62px] max-w-[1100px] items-center justify-between gap-3 px-7 max-[1024px]:px-4 sm:gap-6">
        <Link href="/" className="flex min-w-0 items-center gap-2 no-underline">
          <TenantBrandMark
            logoUrl={logoUrl}
            name={fullName}
            size={30}
            className="h-[30px] w-[30px] shrink-0 rounded-full"
          />
          <div className="min-w-0 truncate" title={fullName}>
            <span className="text-[13px] font-extrabold leading-none text-[var(--fba-tx)]">
              {brandName}
            </span>
            {hasAcademySuffix ? (
              <span className="text-[13px] font-normal leading-none text-[var(--fba-tx3)] max-[400px]:hidden">
                {" "}
                Academy
              </span>
            ) : null}
          </div>
        </Link>
        <nav className="hidden items-center gap-7 lg:flex" aria-label="Site">
          {navLinks.map((link) => (
            <Link
              key={link.label}
              href={linkHref(link)}
              onClick={(event) => {
                handleNavClick(event, link.sectionId);
              }}
              className="text-[13px] font-medium text-[var(--fba-tx2)] no-underline transition-colors hover:text-[var(--fba-tx)]"
            >
              {link.label}
            </Link>
          ))}
        </nav>
        <div className="flex shrink-0 items-center gap-2.5">
          <FbaDarkModeButton darkMode={darkMode} onToggle={onToggleDark} />
          <Link
            href={primaryAuthHref}
            className="hidden rounded-lg border-[1.5px] border-[var(--fba-bdr2)] bg-[var(--fba-surf)] px-5 py-[10px] text-[13px] font-semibold text-[var(--fba-tx)] no-underline transition-colors hover:border-[var(--fba-tx3)] hover:bg-[var(--fba-bg2)] sm:inline-block"
          >
            {primaryAuthLabel}
          </Link>
          <Link
            href={startHref}
            onClick={() => {
              captureLandingCtaClick("nav_start_free");
            }}
            className="hidden whitespace-nowrap rounded-lg bg-[var(--fba-ind)] px-4 py-[11px] text-xs font-bold text-white no-underline transition-colors hover:bg-[var(--fba-ind-d)] min-[420px]:inline-block sm:px-5"
          >
            Start Free →
          </Link>
          {/* Phones and tablets: every section link plus Sign in (QA review 1 C16). */}
          <button
            type="button"
            onClick={() => {
              setMenuOpen((open) => !open);
            }}
            aria-expanded={menuOpen}
            aria-controls="landing-mobile-menu"
            aria-label={menuOpen ? "Close menu" : "Open menu"}
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg border-[1.5px] border-[var(--fba-bdr2)] bg-[var(--fba-surf)] text-[var(--fba-tx)] transition-colors hover:bg-[var(--fba-bg2)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fba-ind)] lg:hidden"
          >
            {menuOpen ? (
              <X className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Menu className="h-5 w-5" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>
      {menuOpen ? (
        <div
          id="landing-mobile-menu"
          className="border-t border-[var(--fba-bdr)] bg-[var(--fba-surf)] px-4 pb-5 pt-2 lg:hidden"
        >
          <nav aria-label="Site" className="mx-auto flex max-w-[1100px] flex-col">
            {navLinks.map((link) => (
              <Link
                key={link.label}
                href={linkHref(link)}
                onClick={(event) => {
                  handleNavClick(event, link.sectionId);
                }}
                className="border-b border-[var(--fba-bdr)] py-3.5 text-[15px] font-semibold text-[var(--fba-tx)] no-underline"
              >
                {link.label}
              </Link>
            ))}
          </nav>
          <div className="mx-auto mt-4 grid max-w-[1100px] grid-cols-2 gap-2.5">
            <Link
              href={primaryAuthHref}
              onClick={() => {
                setMenuOpen(false);
              }}
              className="rounded-lg border-[1.5px] border-[var(--fba-bdr2)] bg-[var(--fba-surf)] py-3 text-center text-sm font-semibold text-[var(--fba-tx)] no-underline"
            >
              {primaryAuthLabel}
            </Link>
            <Link
              href={startHref}
              onClick={() => {
                setMenuOpen(false);
                captureLandingCtaClick("nav_start_free");
              }}
              className="rounded-lg bg-[var(--fba-ind)] py-3 text-center text-sm font-bold text-white no-underline"
            >
              Start Free →
            </Link>
          </div>
        </div>
      ) : null}
    </div>
  );
}
