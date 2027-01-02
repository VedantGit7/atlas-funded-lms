import type {
  HomePageContent,
  UpdateHomePageRequest,
} from "@atlas/contracts/domain-branding/schemas/home-page";
import type {
  ResolvedFeatureSection,
  ResolvedHomePage,
} from "../../../../features/public/components/landing/home-page-content";

/**
 * Between the saved home page words and the editor's form. The form opens on
 * the words visitors see; on save, words left as they are (or emptied) become
 * null, "use the built-in words", so they keep following the academy's setup.
 */

export type Form = ResolvedHomePage;
export type SectionKey = Exclude<keyof Form, "hero">;

export const SECTION_LABELS: Record<keyof Form, string> = {
  noticeBar: "Notice bar",
  whatsapp: "WhatsApp chat button",
  hero: "Top of the page",
  stats: "Numbers strip",
  howItWorks: "How it works",
  diagnostic: "Diagnostic",
  tools: "Free tools",
  pricing: "Pricing",
  testimonials: "Success stories",
  whoItsFor: "Who it's for",
  faq: "Questions and answers",
  finalCta: "Closing call to action",
};

/* ------------------------------------------------------------------------ */
/* Saved words <-> form                                                      */
/* ------------------------------------------------------------------------ */

function orBuiltIn(value: string | null | undefined, builtIn: string): string {
  return value?.trim() ? value : builtIn;
}

function featureSectionToForm(
  written: HomePageContent["diagnostic"],
  builtIn: ResolvedFeatureSection,
): ResolvedFeatureSection {
  return {
    visible: written.visible,
    badge: orBuiltIn(written.badge, builtIn.badge),
    heading: orBuiltIn(written.heading, builtIn.heading),
    body: orBuiltIn(written.body, builtIn.body),
    bullets: written.bullets ?? builtIn.bullets,
    buttonLabel: orBuiltIn(written.buttonLabel, builtIn.buttonLabel),
    note: orBuiltIn(written.note, builtIn.note),
  };
}

/** The form opens on the words visitors see; links are shown as written. */
export function toForm(content: HomePageContent, builtIn: Form): Form {
  const ownHeadline = Boolean(content.hero.headline?.trim());
  return {
    noticeBar: {
      visible: content.noticeBar.visible,
      text: orBuiltIn(content.noticeBar.text, builtIn.noticeBar.text),
      linkLabel: content.noticeBar.linkLabel ?? "",
      linkHref: content.noticeBar.linkHref ?? "",
    },
    whatsapp: {
      visible: content.whatsapp.visible,
      number: content.whatsapp.number ?? "",
      message: orBuiltIn(content.whatsapp.message, builtIn.whatsapp.message),
    },
    hero: {
      badge: orBuiltIn(content.hero.badge, builtIn.hero.badge),
      headline: orBuiltIn(content.hero.headline, builtIn.hero.headline),
      headlineAccent: ownHeadline
        ? (content.hero.headlineAccent ?? "")
        : orBuiltIn(content.hero.headlineAccent, builtIn.hero.headlineAccent),
      subheadline: orBuiltIn(content.hero.subheadline, builtIn.hero.subheadline),
      primaryLabel: orBuiltIn(content.hero.primaryLabel, builtIn.hero.primaryLabel),
      primaryHref: orBuiltIn(content.hero.primaryHref, builtIn.hero.primaryHref),
      secondaryLabel: orBuiltIn(content.hero.secondaryLabel, builtIn.hero.secondaryLabel),
      secondaryHref: orBuiltIn(content.hero.secondaryHref, builtIn.hero.secondaryHref),
      trustLine: orBuiltIn(content.hero.trustLine, builtIn.hero.trustLine),
    },
    stats: { visible: content.stats.visible, items: content.stats.items ?? builtIn.stats.items },
    howItWorks: {
      visible: content.howItWorks.visible,
      eyebrow: orBuiltIn(content.howItWorks.eyebrow, builtIn.howItWorks.eyebrow),
      heading: orBuiltIn(content.howItWorks.heading, builtIn.howItWorks.heading),
      intro: orBuiltIn(content.howItWorks.intro, builtIn.howItWorks.intro),
      steps: content.howItWorks.steps ?? builtIn.howItWorks.steps,
    },
    diagnostic: featureSectionToForm(content.diagnostic, builtIn.diagnostic),
    tools: featureSectionToForm(content.tools, builtIn.tools),
    pricing: {
      visible: content.pricing.visible,
      eyebrow: orBuiltIn(content.pricing.eyebrow, builtIn.pricing.eyebrow),
      heading: orBuiltIn(content.pricing.heading, builtIn.pricing.heading),
      intro: orBuiltIn(content.pricing.intro, builtIn.pricing.intro),
      plans: content.pricing.plans ?? builtIn.pricing.plans,
    },
    testimonials: {
      visible: content.testimonials.visible,
      eyebrow: orBuiltIn(content.testimonials.eyebrow, builtIn.testimonials.eyebrow),
      heading: orBuiltIn(content.testimonials.heading, builtIn.testimonials.heading),
      items: content.testimonials.items ?? builtIn.testimonials.items,
    },
    whoItsFor: {
      visible: content.whoItsFor.visible,
      eyebrow: orBuiltIn(content.whoItsFor.eyebrow, builtIn.whoItsFor.eyebrow),
      heading: orBuiltIn(content.whoItsFor.heading, builtIn.whoItsFor.heading),
      intro: orBuiltIn(content.whoItsFor.intro, builtIn.whoItsFor.intro),
      items: content.whoItsFor.items ?? builtIn.whoItsFor.items,
    },
    faq: {
      visible: content.faq.visible,
      eyebrow: orBuiltIn(content.faq.eyebrow, builtIn.faq.eyebrow),
      heading: orBuiltIn(content.faq.heading, builtIn.faq.heading),
      items: content.faq.items ?? builtIn.faq.items,
    },
    finalCta: {
      visible: content.finalCta.visible,
      eyebrow: orBuiltIn(content.finalCta.eyebrow, builtIn.finalCta.eyebrow),
      heading: orBuiltIn(content.finalCta.heading, builtIn.finalCta.heading),
      body: orBuiltIn(content.finalCta.body, builtIn.finalCta.body),
      buttonLabel: orBuiltIn(content.finalCta.buttonLabel, builtIn.finalCta.buttonLabel),
      buttonHref: orBuiltIn(content.finalCta.buttonHref, builtIn.finalCta.buttonHref),
      note: orBuiltIn(content.finalCta.note, builtIn.finalCta.note),
    },
  };
}

/** Unchanged or emptied words are saved as null: "use the built-in words". */
function own(value: string, builtIn: string): string | null {
  const trimmed = value.trim();
  return trimmed === "" || trimmed === builtIn.trim() ? null : trimmed;
}

function ownList<T>(items: T[], builtIn: T[]): T[] | null {
  return JSON.stringify(items) === JSON.stringify(builtIn) ? null : items;
}

function blankToNull(value: string | null): string | null {
  return value?.trim() ? value.trim() : null;
}

function featureSectionToPayload(form: ResolvedFeatureSection, builtIn: ResolvedFeatureSection) {
  return {
    visible: form.visible,
    badge: own(form.badge, builtIn.badge),
    heading: own(form.heading, builtIn.heading),
    body: own(form.body, builtIn.body),
    bullets: ownList(form.bullets, builtIn.bullets),
    buttonLabel: own(form.buttonLabel, builtIn.buttonLabel),
    note: own(form.note, builtIn.note),
  };
}

export function toPayload(form: Form, builtIn: Form): UpdateHomePageRequest {
  const headline = own(form.hero.headline, builtIn.hero.headline);
  return {
    noticeBar: {
      visible: form.noticeBar.visible,
      text: own(form.noticeBar.text, builtIn.noticeBar.text),
      linkLabel: blankToNull(form.noticeBar.linkLabel),
      linkHref: blankToNull(form.noticeBar.linkHref),
    },
    whatsapp: {
      visible: form.whatsapp.visible,
      number: blankToNull(form.whatsapp.number),
      message: own(form.whatsapp.message, builtIn.whatsapp.message),
    },
    hero: {
      badge: own(form.hero.badge, builtIn.hero.badge),
      headline,
      // With a headline of the academy's own, the second line is exactly what
      // the form shows (possibly nothing), since no built-in one applies.
      headlineAccent: headline
        ? blankToNull(form.hero.headlineAccent)
        : own(form.hero.headlineAccent, builtIn.hero.headlineAccent),
      subheadline: own(form.hero.subheadline, builtIn.hero.subheadline),
      primaryLabel: own(form.hero.primaryLabel, builtIn.hero.primaryLabel),
      primaryHref: own(form.hero.primaryHref, builtIn.hero.primaryHref),
      secondaryLabel: own(form.hero.secondaryLabel, builtIn.hero.secondaryLabel),
      secondaryHref: own(form.hero.secondaryHref, builtIn.hero.secondaryHref),
      trustLine: own(form.hero.trustLine, builtIn.hero.trustLine),
    },
    stats: { visible: form.stats.visible, items: ownList(form.stats.items, builtIn.stats.items) },
    howItWorks: {
      visible: form.howItWorks.visible,
      eyebrow: own(form.howItWorks.eyebrow, builtIn.howItWorks.eyebrow),
      heading: own(form.howItWorks.heading, builtIn.howItWorks.heading),
      intro: own(form.howItWorks.intro, builtIn.howItWorks.intro),
      steps: ownList(
        form.howItWorks.steps.map((step) => ({
          ...step,
          linkLabel: blankToNull(step.linkLabel),
          linkHref: blankToNull(step.linkHref),
        })),
        builtIn.howItWorks.steps,
      ),
    },
    diagnostic: featureSectionToPayload(form.diagnostic, builtIn.diagnostic),
    tools: featureSectionToPayload(form.tools, builtIn.tools),
    pricing: {
      visible: form.pricing.visible,
      eyebrow: own(form.pricing.eyebrow, builtIn.pricing.eyebrow),
      heading: own(form.pricing.heading, builtIn.pricing.heading),
      intro: own(form.pricing.intro, builtIn.pricing.intro),
      plans: ownList(
        form.pricing.plans.map((plan) => ({
          ...plan,
          period: blankToNull(plan.period),
          note: blankToNull(plan.note),
          highlightLabel: blankToNull(plan.highlightLabel),
          features: plan.features.map((feature) => feature.trim()).filter(Boolean),
        })),
        builtIn.pricing.plans,
      ),
    },
    testimonials: {
      visible: form.testimonials.visible,
      eyebrow: own(form.testimonials.eyebrow, builtIn.testimonials.eyebrow),
      heading: own(form.testimonials.heading, builtIn.testimonials.heading),
      items: ownList(
        form.testimonials.items.map((item) => ({
          ...item,
          detail: blankToNull(item.detail),
          badge: blankToNull(item.badge),
        })),
        builtIn.testimonials.items,
      ),
    },
    whoItsFor: {
      visible: form.whoItsFor.visible,
      eyebrow: own(form.whoItsFor.eyebrow, builtIn.whoItsFor.eyebrow),
      heading: own(form.whoItsFor.heading, builtIn.whoItsFor.heading),
      intro: own(form.whoItsFor.intro, builtIn.whoItsFor.intro),
      items: ownList(form.whoItsFor.items, builtIn.whoItsFor.items),
    },
    faq: {
      visible: form.faq.visible,
      eyebrow: own(form.faq.eyebrow, builtIn.faq.eyebrow),
      heading: own(form.faq.heading, builtIn.faq.heading),
      items: ownList(form.faq.items, builtIn.faq.items),
    },
    finalCta: {
      visible: form.finalCta.visible,
      eyebrow: own(form.finalCta.eyebrow, builtIn.finalCta.eyebrow),
      heading: own(form.finalCta.heading, builtIn.finalCta.heading),
      body: own(form.finalCta.body, builtIn.finalCta.body),
      buttonLabel: own(form.finalCta.buttonLabel, builtIn.finalCta.buttonLabel),
      buttonHref: own(form.finalCta.buttonHref, builtIn.finalCta.buttonHref),
      note: own(form.finalCta.note, builtIn.finalCta.note),
    },
  };
}

const ITEM_NAMES: Partial<Record<string, string>> = {
  items: "item",
  steps: "step",
  bullets: "point",
  plans: "plan",
  features: "feature",
};

/** "Questions and answers, item 3: Too long" from a schema issue. */
export function describeIssue(path: PropertyKey[], message: string): string {
  const [section, ...rest] = path;
  const label =
    typeof section === "string" && section in SECTION_LABELS
      ? SECTION_LABELS[section as keyof Form]
      : String(section);
  const parts: string[] = [label];
  for (let i = 0; i < rest.length; i += 1) {
    const key = rest[i];
    const next = rest[i + 1];
    if (typeof key === "string" && typeof next === "number") {
      parts.push(`${ITEM_NAMES[key] ?? key} ${next + 1}`);
      i += 1;
    } else if (typeof key === "string") {
      parts.push(key.replace(/([A-Z])/g, " $1").toLowerCase());
    }
  }
  return `${parts.join(", ")}: ${message}`;
}
