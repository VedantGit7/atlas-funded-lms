import {
  PublicLandingCopySchema,
  PublicLandingCtaSchema,
  type PublicLandingCopy,
  type PublicLandingPage,
} from "../schemas/public-landing";
import { HomePageContentSchema, type HomePageContent } from "../schemas/home-page";

const DEFAULT_PRIMARY_CTA = PublicLandingCtaSchema.parse({
  label: "Start diagnostic",
  href: "/diagnostic",
});

const DEFAULT_SECONDARY_CTAS = [
  PublicLandingCtaSchema.parse({ label: "Sign in", href: "/login" }),
  PublicLandingCtaSchema.parse({ label: "Create account", href: "/signup" }),
];

/** Shown until the academy writes its own; the homepage uses its own copy then. */
export const DEFAULT_SUBHEADLINE =
  "Explore diagnostic assessment, sign in to continue learning, or create an account to join this academy.";

/** Where the home page's words sit inside public_landing_copy_json. */
export const HOME_PAGE_COPY_KEY = "homePage";

/**
 * The home page's words from the landing copy. Anything missing or unreadable
 * falls back to null fields, which the page shows as its built-in words, so a
 * bad value never takes the home page down.
 */
export function resolveHomePageContent(raw: Record<string, unknown> | null): HomePageContent {
  const value = raw?.[HOME_PAGE_COPY_KEY];
  const parsed = HomePageContentSchema.safeParse(
    value && typeof value === "object" && !Array.isArray(value) ? value : {},
  );
  return parsed.success ? parsed.data : HomePageContentSchema.parse({});
}

export function resolvePublicLandingCopy(
  raw: Record<string, unknown> | null,
  slug: string,
): PublicLandingCopy | null {
  if (!raw) {
    return slug === "home" ? {} : null;
  }

  const slugEntry = raw[slug];
  if (slugEntry && typeof slugEntry === "object" && !Array.isArray(slugEntry)) {
    const parsed = PublicLandingCopySchema.safeParse(slugEntry);
    return parsed.success ? parsed.data : null;
  }

  if (slug === "home" && typeof raw["headline"] === "string") {
    const parsed = PublicLandingCopySchema.safeParse(raw);
    return parsed.success ? parsed.data : {};
  }

  if (slug === "home") {
    return {};
  }

  return null;
}

export function buildPublicLandingPage(args: {
  slug: string;
  publicName: string | null;
  issuerName: string | null;
  copy: PublicLandingCopy | null;
}): PublicLandingPage {
  const copy = args.copy ?? {};
  const headline = copy.headline ?? args.publicName ?? "Welcome";
  const featuredCredentialId = copy.featuredCredentialId?.trim() || null;

  return {
    slug: args.slug,
    publicName: args.publicName,
    issuerName: args.issuerName,
    headline,
    subheadline: copy.subheadline ?? DEFAULT_SUBHEADLINE,
    trustProof: copy.trustProof ?? null,
    primaryCta: copy.primaryCta ?? DEFAULT_PRIMARY_CTA,
    secondaryCtas: DEFAULT_SECONDARY_CTAS,
    featuredVerifyHref: featuredCredentialId ? `/verify/${featuredCredentialId}` : null,
    footerText: copy.footerText ?? null,
    metaTitle: copy.metaTitle?.trim() || null,
    metaDescription: copy.metaDescription?.trim() || null,
  };
}
