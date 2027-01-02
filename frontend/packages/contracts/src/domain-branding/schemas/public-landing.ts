import { z } from "zod";
import { HomePageContentSchema } from "./home-page";

export const PublicLandingSlugParamsSchema = z.object({
  slug: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[a-z0-9-]+$/),
});

export const PublicLandingCtaSchema = z.object({
  label: z.string().min(1).max(120),
  href: z.string().min(1).max(300),
});

export const PublicLandingCopySchema = z.object({
  headline: z.string().max(200).optional(),
  subheadline: z.string().max(500).optional(),
  trustProof: z.string().max(300).optional(),
  footerText: z.string().max(500).optional(),
  featuredCredentialId: z.string().max(120).optional(),
  primaryCta: PublicLandingCtaSchema.optional(),
  /** Extra pages only (Admin › Branding › Landing pages): the search title and description. */
  metaTitle: z.string().max(70).optional(),
  metaDescription: z.string().max(200).optional(),
});

export const PublicLandingPageSchema = z.object({
  slug: z.string(),
  publicName: z.string().nullable(),
  issuerName: z.string().nullable(),
  headline: z.string(),
  subheadline: z.string().nullable(),
  trustProof: z.string().nullable(),
  primaryCta: PublicLandingCtaSchema,
  secondaryCtas: z.array(PublicLandingCtaSchema),
  featuredVerifyHref: z.string().nullable(),
  footerText: z.string().nullable(),
  /** The page's own search title and description; null uses the headline. */
  metaTitle: z.string().nullable().optional(),
  metaDescription: z.string().nullable().optional(),
  // True only when the academy has a published diagnostic assessment. The
  // landing hides its diagnostic calls to action otherwise, so a visitor never
  // starts one that fails. Set by the public landing route.
  diagnosticAvailable: z.boolean().optional(),
  // The home page's editable words (Admin › Branding › Home Page). Only on the
  // "home" slug; null fields mean the page's built-in words.
  homePage: HomePageContentSchema.optional(),
});

export const PublicLandingResponseSchema = z.object({
  data: PublicLandingPageSchema,
});

export type PublicLandingCopy = z.infer<typeof PublicLandingCopySchema>;
export type PublicLandingPage = z.infer<typeof PublicLandingPageSchema>;
