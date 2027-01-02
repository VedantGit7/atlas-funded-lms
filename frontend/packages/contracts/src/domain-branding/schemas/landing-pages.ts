import { z } from "zod";

/**
 * Extra public pages at `/p/{slug}`, such as a city page ("trading course in
 * Chennai") or a page for one campaign (competitor plan #5). Each is kept in
 * the branding's landing copy under its slug, so it's published with the rest
 * of the branding.
 */

/** Keys of the landing copy that aren't extra pages. */
export const RESERVED_LANDING_KEYS = [
  "home",
  "homePage",
  "aboutSchool",
  "headline",
  "subheadline",
  "trustProof",
  "footerText",
  "featuredCredentialId",
  "primaryCta",
] as const;

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function isLandingPageSlug(key: string): boolean {
  return (
    key.length >= 2 &&
    key.length <= 60 &&
    SLUG_PATTERN.test(key) &&
    !(RESERVED_LANDING_KEYS as readonly string[]).includes(key)
  );
}

/** Blank text is left out, so the page falls back to its built-in words. */
function optionalText(max: number) {
  return z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.string().trim().max(max).optional(),
  );
}

export const LandingPageEntrySchema = z.object({
  slug: z.string().trim().toLowerCase().refine(isLandingPageSlug, {
    message: "Use 2 to 60 lowercase letters, numbers and hyphens, such as trading-course-chennai",
  }),
  headline: z.string().trim().min(1, "Add a headline").max(200),
  subheadline: optionalText(500),
  trustProof: optionalText(300),
  footerText: optionalText(500),
  primaryCta: z
    .object({
      label: z.string().trim().min(1).max(120),
      href: z.string().trim().min(1).max(300),
    })
    .optional(),
  /** The title search engines and browser tabs show; the headline when blank. */
  metaTitle: optionalText(70),
  /** The line under the title in search results. */
  metaDescription: optionalText(200),
});

export const UpdateLandingPagesRequestSchema = z
  .object({ pages: z.array(LandingPageEntrySchema).max(50) })
  .superRefine((value, ctx) => {
    const seen = new Set<string>();
    value.pages.forEach((page, index) => {
      if (seen.has(page.slug)) {
        ctx.addIssue({
          code: "custom",
          path: ["pages", index, "slug"],
          message: "Two pages can't share an address",
        });
      }
      seen.add(page.slug);
    });
  });

export const LandingPagesResponseSchema = z.object({
  data: z.object({ pages: z.array(LandingPageEntrySchema) }),
});

export type LandingPageEntry = z.infer<typeof LandingPageEntrySchema>;
export type UpdateLandingPagesRequest = z.infer<typeof UpdateLandingPagesRequestSchema>;
export type LandingPagesResponse = z.infer<typeof LandingPagesResponseSchema>;
