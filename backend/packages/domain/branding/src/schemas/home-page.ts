import { z } from "zod";

/**
 * The words on the academy's public home page, edited in Admin › Branding ›
 * Home Page. Stored in tenant_branding's public_landing_copy_json under the
 * `homePage` key, so it goes through the same draft, publish and history steps
 * as the rest of the branding, with no table change.
 *
 * Every text field and every list may be null: null means "use the built-in
 * words". The built-in words change with the academy's setup (for example
 * whether a diagnostic is published), so they live with the page, not here.
 */

const text = (max: number) => z.string().trim().max(max);

/** Optional text: empty input is stored as null, which means "built-in words". */
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .default(null)
    .transform((value) => (value ? value : null));

/**
 * A link a visitor can follow: a page on this site, a section of the home page,
 * a web address or an email address. Nothing that runs script.
 */
export const HomePageHrefSchema = z
  .string()
  .trim()
  .min(1)
  .max(300)
  .refine(
    (value) =>
      (value.startsWith("/") && !value.startsWith("//")) ||
      value.startsWith("#") ||
      /^https?:\/\/[^\s]+$/i.test(value) ||
      /^mailto:[^\s]+$/i.test(value),
    "Use a page on this site (starting with /), a section (#faq), a full web address or mailto:",
  );

const optionalHref = HomePageHrefSchema.nullable()
  .default(null)
  .or(z.literal("").transform(() => null));

const listOf = <T extends z.ZodType>(item: T, max: number) =>
  z.array(item).max(max).nullable().default(null);

export const HomePageFeatureSchema = z.object({
  title: text(80).min(1),
  body: text(300).default(""),
});

export const HomePageStepSchema = z.object({
  title: text(80).min(1),
  body: text(400).default(""),
  linkLabel: optionalText(60),
  linkHref: optionalHref,
});

export const HomePageStatSchema = z.object({
  value: text(20).min(1),
  label: text(60).min(1),
});

export const HomePageTestimonialSchema = z.object({
  quote: text(500).min(1),
  name: text(60).min(1),
  detail: optionalText(80),
  badge: optionalText(30),
});

export const HomePageFaqSchema = z.object({
  question: text(200).min(1),
  answer: text(1200).min(1),
});

export const HomePagePlanSchema = z.object({
  name: text(40).min(1),
  price: text(20).min(1),
  period: optionalText(30),
  note: optionalText(80),
  buttonLabel: text(40).min(1),
  buttonHref: HomePageHrefSchema,
  highlighted: z.boolean().default(false),
  highlightLabel: optionalText(30),
  features: z.array(text(120).min(1)).max(12).default([]),
});

const sectionHeading = {
  eyebrow: optionalText(40),
  heading: optionalText(160),
  intro: optionalText(400),
};

export const HomePageHeroSchema = z.object({
  badge: optionalText(80),
  headline: optionalText(120),
  /** Second line of the headline, shown in the accent colour. */
  headlineAccent: optionalText(120),
  subheadline: optionalText(400),
  primaryLabel: optionalText(60),
  primaryHref: optionalHref,
  secondaryLabel: optionalText(60),
  secondaryHref: optionalHref,
  trustLine: optionalText(160),
});

export const HomePageStatsSchema = z.object({
  visible: z.boolean().default(true),
  items: listOf(HomePageStatSchema, 4),
});

export const HomePageHowItWorksSchema = z.object({
  visible: z.boolean().default(true),
  ...sectionHeading,
  steps: listOf(HomePageStepSchema, 4),
});

/** The diagnostic and free tools sections share one shape. */
export const HomePageFeatureSectionSchema = z.object({
  visible: z.boolean().default(true),
  badge: optionalText(60),
  heading: optionalText(160),
  body: optionalText(500),
  bullets: listOf(HomePageFeatureSchema, 5),
  buttonLabel: optionalText(60),
  note: optionalText(120),
});

export const HomePagePricingSchema = z.object({
  // Pricing was switched off at the owner's request (13 Dec 2026), so it stays
  // off until someone turns it on here.
  visible: z.boolean().default(false),
  ...sectionHeading,
  plans: listOf(HomePagePlanSchema, 4),
});

export const HomePageTestimonialsSchema = z.object({
  visible: z.boolean().default(true),
  eyebrow: optionalText(40),
  heading: optionalText(160),
  items: listOf(HomePageTestimonialSchema, 6),
});

export const HomePageWhoItsForSchema = z.object({
  visible: z.boolean().default(true),
  ...sectionHeading,
  items: listOf(HomePageFeatureSchema, 4),
});

export const HomePageFaqSectionSchema = z.object({
  visible: z.boolean().default(true),
  eyebrow: optionalText(40),
  heading: optionalText(160),
  items: listOf(HomePageFaqSchema, 20),
});

export const HomePageFinalCtaSchema = z.object({
  visible: z.boolean().default(true),
  eyebrow: optionalText(40),
  heading: optionalText(160),
  body: optionalText(400),
  buttonLabel: optionalText(60),
  buttonHref: optionalHref,
  note: optionalText(120),
});

/**
 * A thin line above the header on every public page, such as "Trading here is
 * simulated". Off until the academy turns it on.
 */
export const HomePageNoticeBarSchema = z.object({
  visible: z.boolean().default(false),
  text: optionalText(200),
  linkLabel: optionalText(40),
  linkHref: optionalHref,
});

/**
 * A "Chat on WhatsApp" button on course pages and free lessons. The number is
 * stored as digits with the country code (wa.me links take no "+"). Off until
 * the academy turns it on.
 */
export const HomePageWhatsappSchema = z.object({
  visible: z.boolean().default(false),
  number: z
    .preprocess(
      (value) => (typeof value === "string" ? value.replace(/[\s()+-]/g, "") || null : value),
      z
        .string()
        .regex(/^\d{8,15}$/, "Use the full number with the country code, such as 919876543210")
        .nullable(),
    )
    .default(null),
  /** The first message, filled in for the visitor; the course name is added after it. */
  message: optionalText(200),
});

export const HomePageContentSchema = z.object({
  noticeBar: HomePageNoticeBarSchema.default(HomePageNoticeBarSchema.parse({})),
  whatsapp: HomePageWhatsappSchema.default(HomePageWhatsappSchema.parse({})),
  hero: HomePageHeroSchema.default(HomePageHeroSchema.parse({})),
  stats: HomePageStatsSchema.default(HomePageStatsSchema.parse({})),
  howItWorks: HomePageHowItWorksSchema.default(HomePageHowItWorksSchema.parse({})),
  diagnostic: HomePageFeatureSectionSchema.default(HomePageFeatureSectionSchema.parse({})),
  tools: HomePageFeatureSectionSchema.default(HomePageFeatureSectionSchema.parse({})),
  pricing: HomePagePricingSchema.default(HomePagePricingSchema.parse({})),
  testimonials: HomePageTestimonialsSchema.default(HomePageTestimonialsSchema.parse({})),
  whoItsFor: HomePageWhoItsForSchema.default(HomePageWhoItsForSchema.parse({})),
  faq: HomePageFaqSectionSchema.default(HomePageFaqSectionSchema.parse({})),
  finalCta: HomePageFinalCtaSchema.default(HomePageFinalCtaSchema.parse({})),
});

/** GET view for the admin editor. */
export const HomePageViewSchema = z.object({
  content: HomePageContentSchema,
  /** Whether the academy has a published diagnostic, so the editor shows the right built-in words. */
  diagnosticAvailable: z.boolean(),
});

export const HomePageResponseSchema = z.object({
  data: HomePageViewSchema,
});

export const UpdateHomePageRequestSchema = HomePageContentSchema;

export type HomePageFeature = z.infer<typeof HomePageFeatureSchema>;
export type HomePageStep = z.infer<typeof HomePageStepSchema>;
export type HomePageStat = z.infer<typeof HomePageStatSchema>;
export type HomePageTestimonial = z.infer<typeof HomePageTestimonialSchema>;
export type HomePageFaq = z.infer<typeof HomePageFaqSchema>;
export type HomePagePlan = z.infer<typeof HomePagePlanSchema>;
export type HomePageContent = z.infer<typeof HomePageContentSchema>;
export type HomePageView = z.infer<typeof HomePageViewSchema>;
export type HomePageResponse = z.infer<typeof HomePageResponseSchema>;
export type UpdateHomePageRequest = z.input<typeof UpdateHomePageRequestSchema>;
