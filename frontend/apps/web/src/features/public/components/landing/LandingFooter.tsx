import Link from "next/link";
import { TenantBrandMark } from "@/components/patterns/TenantBrandMark";
import { DEFAULT_SECTION_VISIBILITY, type HomePageSectionVisibility } from "./home-page-sections";

type FooterLink = { label: string; href: string };

type LandingFooterProps = {
  brandName: string;
  footerText: string | null;
  logoUrl: string | null;
  diagnosticAvailable: boolean;
  affiliateEnabled: boolean;
  supportEmail: string | null;
  /** Published glossary terms exist; the Glossary link shows only then. */
  glossaryAvailable?: boolean;
  /** Approved learner results exist; the Results link shows only then. */
  resultsAvailable?: boolean;
  /** Home page sections that are on; links to switched-off ones are left out. */
  sections?: HomePageSectionVisibility;
};

/**
 * The public site's footer, shared by the homepage, the course catalogue and
 * the free tools. Every link goes somewhere real: Blog had no page and Contact
 * pointed at "#" (QA review 1 M1); Affiliate only shows while the academy runs
 * a programme (M2); Contact only when the academy has a support address.
 */
export function LandingFooter({
  brandName,
  footerText,
  logoUrl,
  diagnosticAvailable,
  affiliateEnabled,
  supportEmail,
  glossaryAvailable = false,
  resultsAvailable = false,
  sections = DEFAULT_SECTION_VISIBILITY,
}: LandingFooterProps) {
  const columns: Array<{ title: string; links: FooterLink[] }> = [
    {
      title: "Learn",
      links: [
        ...(diagnosticAvailable ? [{ label: "Free Diagnostic", href: "/diagnostic" }] : []),
        { label: "Free Tools", href: "/tools" },
        { label: "Courses", href: "/courses" },
        ...(glossaryAvailable ? [{ label: "Glossary", href: "/glossary" }] : []),
        ...(resultsAvailable ? [{ label: "Results", href: "/results" }] : []),
        ...(sections.pricing ? [{ label: "Pricing", href: "/#pricing" }] : []),
      ],
    },
    {
      title: "Academy",
      links: [
        ...(sections.whoItsFor ? [{ label: "About", href: "/#about" }] : []),
        ...(affiliateEnabled ? [{ label: "Affiliate Program", href: "/affiliate" }] : []),
        ...(sections.faq ? [{ label: "FAQ", href: "/#faq" }] : []),
        ...(supportEmail ? [{ label: "Contact", href: `mailto:${supportEmail}` }] : []),
      ],
    },
    {
      title: "Legal",
      links: [
        { label: "Privacy Policy", href: "/privacy" },
        { label: "Terms of Service", href: "/terms" },
        { label: "Disclaimer", href: "/disclaimer" },
      ],
    },
  ];

  return (
    <footer className="bg-[var(--fba-footer-bg)] px-7 pb-10 pt-16 max-[768px]:px-4">
      <div className="mx-auto max-w-[1100px]">
        <div className="mb-[52px] flex flex-wrap gap-14 max-[640px]:gap-10">
          <div className="min-w-[220px] flex-[2]">
            <div className="mb-[18px] flex items-center gap-2">
              <TenantBrandMark
                logoUrl={logoUrl}
                name={brandName}
                size={30}
                className="h-[30px] w-[30px] shrink-0 rounded-full"
              />
              <span className="text-[13px] font-extrabold leading-none text-white">
                {brandName}
              </span>
            </div>
            <p className="m-0 max-w-[260px] text-[13px] leading-[1.75] text-white/60">
              {footerText ||
                "The prop trading academy that prepares you to pass funded evaluations, the right way, the first time."}
            </p>
          </div>
          {columns.map((col) => (
            <div key={col.title} className="min-w-[120px] flex-1">
              <div className="mb-[18px] text-[10px] font-semibold uppercase tracking-[0.14em] text-white/70">
                {col.title}
              </div>
              <ul className="m-0 flex list-none flex-col gap-[11px] p-0">
                {col.links.map((link) => (
                  <li key={link.label}>
                    {link.href.startsWith("mailto:") ? (
                      <a
                        href={link.href}
                        className="text-[13px] text-white/70 no-underline transition-colors hover:text-white"
                      >
                        {link.label}
                      </a>
                    ) : (
                      <Link
                        href={link.href}
                        className="text-[13px] text-white/70 no-underline transition-colors hover:text-white"
                      >
                        {link.label}
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/8 pt-[26px]">
          <div className="text-xs text-white/70">
            © {new Date().getFullYear()} {brandName}. All rights reserved.
          </div>
          <div className="text-xs text-white/70">
            Not financial advice. Trading involves significant risk of loss.
          </div>
        </div>
      </div>
    </footer>
  );
}
