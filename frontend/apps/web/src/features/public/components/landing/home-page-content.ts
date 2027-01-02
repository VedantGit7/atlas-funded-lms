import type {
  HomePageContent,
  HomePageFaq,
  HomePageFeature,
  HomePagePlan,
  HomePageStat,
  HomePageTestimonial,
} from "@atlas/contracts/domain-branding/schemas/home-page";
import { HomePageContentSchema } from "@atlas/contracts/domain-branding/schemas/home-page";

/**
 * The home page's words. The academy edits them in Admin › Branding › Home
 * Page; anything left empty there uses the built-in words below. Several
 * built-in words depend on whether the academy has published a diagnostic:
 * without one, the diagnostic buttons lead to sign-up instead, so a visitor
 * never starts one that fails (QA review 1 M6).
 */

export type ResolvedStep = {
  title: string;
  body: string;
  linkLabel: string | null;
  linkHref: string | null;
};

export type ResolvedFeatureSection = {
  visible: boolean;
  badge: string;
  heading: string;
  body: string;
  bullets: HomePageFeature[];
  buttonLabel: string;
  note: string;
};

export type ResolvedHomePage = {
  /** The line above the header; the link shows only when both parts are set. */
  noticeBar: { visible: boolean; text: string; linkLabel: string; linkHref: string };
  /** The "Chat on WhatsApp" button on course pages; number is digits, "" when unset. */
  whatsapp: { visible: boolean; number: string; message: string };
  hero: {
    badge: string;
    headline: string;
    /** Empty when the academy wrote a one-line headline. */
    headlineAccent: string;
    subheadline: string;
    primaryLabel: string;
    primaryHref: string;
    secondaryLabel: string;
    secondaryHref: string;
    /** `**words**` are shown in bold. */
    trustLine: string;
  };
  stats: { visible: boolean; items: HomePageStat[] };
  howItWorks: {
    visible: boolean;
    eyebrow: string;
    heading: string;
    intro: string;
    steps: ResolvedStep[];
  };
  diagnostic: ResolvedFeatureSection;
  tools: ResolvedFeatureSection;
  pricing: {
    visible: boolean;
    eyebrow: string;
    heading: string;
    intro: string;
    plans: HomePagePlan[];
  };
  testimonials: {
    visible: boolean;
    eyebrow: string;
    heading: string;
    items: HomePageTestimonial[];
  };
  whoItsFor: {
    visible: boolean;
    eyebrow: string;
    heading: string;
    intro: string;
    items: HomePageFeature[];
  };
  faq: { visible: boolean; eyebrow: string; heading: string; items: HomePageFaq[] };
  finalCta: {
    visible: boolean;
    eyebrow: string;
    heading: string;
    body: string;
    buttonLabel: string;
    buttonHref: string;
    note: string;
  };
};

/** Which home page sections are on, for the menu and footer links. */
export type HomePageSectionVisibility = {
  howItWorks: boolean;
  diagnostic: boolean;
  pricing: boolean;
  whoItsFor: boolean;
  faq: boolean;
};

const EMPTY_CONTENT: HomePageContent = HomePageContentSchema.parse({});

/** The built-in words, as a visitor sees them when nothing has been written. */
export function builtInHomePage(diagnosticAvailable: boolean): ResolvedHomePage {
  const d = diagnosticAvailable;
  return {
    noticeBar: {
      visible: false,
      text: "Trading here is simulated and for learning only. No real money is at risk.",
      linkLabel: "",
      linkHref: "",
    },
    whatsapp: {
      visible: false,
      number: "",
      message: "Hi, I have a question about a course.",
    },
    hero: {
      badge: d
        ? "Free Diagnostic - No Account Required"
        : "Free to Start - No Credit Card Required",
      headline: "Become a Funded",
      headlineAccent: "Trader the Right Way.",
      subheadline: d
        ? "Find out where you stand with a free readiness diagnostic, log every trade in a free journal, then learn the rules and risk habits funded evaluations test, one structured course at a time."
        : "Size every trade with a free risk calculator, log it in a free journal, then learn the rules and risk habits funded evaluations test, one structured course at a time.",
      primaryLabel: d ? "Take the Free Diagnostic →" : "Get Started Free →",
      primaryHref: d ? "/diagnostic" : "/signup",
      secondaryLabel: "Browse Courses",
      secondaryHref: "/courses",
      trustLine: "Trusted by **4,200+** traders · No credit card required · Cancel anytime",
    },
    stats: {
      visible: true,
      items: [
        { value: "4,200+", label: "Students Enrolled" },
        { value: "73%", label: "Evaluation Pass Rate" },
        { value: "12", label: "Structured Courses" },
        { value: "Free", label: "To Start, Always" },
      ],
    },
    howItWorks: {
      visible: true,
      eyebrow: "How It Works",
      heading: "Your Path to Getting Funded",
      intro:
        "Three clear stages, from knowing where you stand to attempting your evaluation with genuine confidence.",
      steps: [
        d
          ? {
              title: "Take the Free Diagnostic",
              body: "A 20-question readiness assessment across risk management, psychology, technical knowledge, and prop firm rules. Free, instant, no signup required.",
              linkLabel: "Free forever →",
              linkHref: "#diagnostic",
            }
          : {
              title: "Create Your Free Account",
              body: "Sign up with your name and email. No credit card. You get the free trade journal and habit tracker, and can look through every course before you buy.",
              linkLabel: "Create a free account →",
              linkHref: "/signup",
            },
        {
          title: "Build Daily Habits",
          body: "Use the free practice tools: trade journal, risk calculator, and habit tracker to build the consistency and discipline that prop firm evaluations are specifically designed to test.",
          linkLabel: "Free tools →",
          linkHref: "#tools",
        },
        {
          title: "Master Your Edge",
          body: "Enroll in structured courses built by funded traders covering risk strategy, evaluation psychology, and firm-specific playbooks, then attempt your challenge with genuine confidence.",
          linkLabel: "See courses →",
          linkHref: "/courses",
        },
      ],
    },
    diagnostic: {
      visible: true,
      badge: "Free · No Signup · 5 Minutes",
      heading: "Know Exactly Where You Stand Before You Risk a Dollar",
      body: "The Trader Readiness Diagnostic gives you a clear, scored breakdown of your evaluation readiness across the four areas that actually determine whether you pass or fail a funded challenge.",
      bullets: [
        {
          title: "Risk Management Score",
          body: "How well you manage position sizing, drawdown, and daily loss limits.",
        },
        {
          title: "Trading Psychology Score",
          body: "Your emotional discipline, revenge trading tendencies, and consistency habits.",
        },
        {
          title: "Evaluation Rules Awareness",
          body: "Knowledge of the specific rules that disqualify most traders from funded accounts.",
        },
      ],
      buttonLabel: "Take the Free Diagnostic →",
      note: "Takes 5 minutes · No account needed · Results are instant",
    },
    tools: {
      visible: true,
      badge: "Free Forever · No Card Needed",
      heading: "Free Practice Tools That Build Real Habits",
      body: "The free practice suite gives you the infrastructure to practice like a professional before any real evaluation money is at stake. The calculator needs no account; your journal and habits save to a free account.",
      bullets: [
        {
          title: "Daily Habit Tracker",
          body: "Track your daily trading rules, build streaks, and develop the consistency evaluations test for.",
        },
        {
          title: "Risk Management Calculator",
          body: "Calculate safe position sizes, daily loss limits, and profit targets for any account size.",
        },
        {
          title: "Trade Journal",
          body: "Log every trade with notes. Over time, patterns emerge, both good habits and recurring mistakes.",
        },
      ],
      buttonLabel: "Open the Free Tools →",
      note: "",
    },
    pricing: {
      visible: false,
      eyebrow: "Pricing",
      heading: "Start Free. Go Deeper When You're Ready.",
      intro:
        "Everything starts free. Upgrade to structured courses when you're ready for real depth.",
      plans: [
        {
          name: "Starter",
          price: "Free",
          period: null,
          note: "Always. No card needed.",
          buttonLabel: "Get Started Free",
          buttonHref: "/signup?plan=starter",
          highlighted: false,
          highlightLabel: null,
          features: [
            ...(d ? ["Trader Readiness Diagnostic"] : []),
            "Daily Habit Tracker",
            "Risk Calculator",
            "Trade Journal",
            "Community (read access)",
          ],
        },
        {
          name: "Foundation",
          price: "$49",
          period: "/month",
          note: "or $249 billed once",
          buttonLabel: "Start Foundation",
          buttonHref: "/courses?plan=foundation",
          highlighted: true,
          highlightLabel: "Most Popular",
          features: [
            "Everything in Starter",
            "8 structured video courses",
            "Evaluation strategy templates",
            "Quiz assessments & progress",
            "Full community access",
            "Firm-specific playbooks",
          ],
        },
        {
          name: "Pro",
          price: "$99",
          period: "/month",
          note: "or $497 billed once",
          buttonLabel: "Start Pro",
          buttonHref: "/courses?plan=pro",
          highlighted: false,
          highlightLabel: null,
          features: [
            "Everything in Foundation",
            "Advanced strategy courses (12 total)",
            "Weekly live Q&A sessions",
            "Personalized diagnostic review",
            "1-on-1 course feedback",
            "Priority support",
          ],
        },
      ],
    },
    testimonials: {
      visible: true,
      eyebrow: "Success Stories",
      heading: "Traders Who Got It Right",
      items: [
        {
          quote:
            "After 3 failed evaluations I finally understood what I was doing wrong. The diagnostic pinpointed my risk management issues immediately. It saved me another $400 in challenge fees.",
          name: "Jordan M.",
          detail: "Now funded at $25K",
          badge: null,
        },
        {
          quote:
            "The daily habit tools changed my consistency completely. I went from overtrading every session to hitting my targets calmly. Passed my first evaluation on the very next attempt.",
          name: "Sarah K.",
          detail: "Passed her first evaluation",
          badge: "Free Tools",
        },
        {
          quote:
            "The structured courses gave me a framework I could actually stick to. Real, applicable content, not generic theory. Cleared a $100K challenge within 6 weeks of completing the Pro course.",
          name: "Michael T.",
          detail: "Cleared $100K challenge",
          badge: null,
        },
      ],
    },
    whoItsFor: {
      visible: true,
      eyebrow: "Who It's For",
      heading: "Built for Every Stage of the Journey",
      intro:
        "Whether you're just getting started or you've failed evaluations before, there's a clear path forward from here.",
      items: [
        {
          title: "Complete Beginners",
          body: "You've heard about prop firm funding but haven't traded professionally yet. The diagnostic tells you exactly what to learn first. No wasted time, no guesswork about where to start.",
        },
        {
          title: "Failed Challengers",
          body: "You've attempted evaluations before and failed. The diagnostic pinpoints exactly why, and the courses give you a concrete path to fixing it before you spend another challenge fee.",
        },
        {
          title: "Consistent Traders",
          body: "You already trade profitably but haven't attempted a funded challenge yet. The courses help you adapt your existing strategy to evaluation constraints without breaking what already works.",
        },
      ],
    },
    faq: {
      visible: true,
      eyebrow: "FAQ",
      heading: "Common Questions",
      items: [
        {
          question: "Do I need trading experience to get started?",
          answer: d
            ? "Not at all. The free diagnostic assesses where you currently stand, whether you're a complete beginner or an experienced trader. It tells you exactly what to work on first, with no prior knowledge assumed."
            : "Not at all. The courses start from the basics, and every course page shows its full outline before you enrol, so you can pick the right starting point.",
        },
        ...(d
          ? [
              {
                question: "What's included in the free diagnostic?",
                answer:
                  "A 20-question assessment covering risk management, trading psychology, technical analysis, and prop firm rule awareness. You get an instant score breakdown by category with specific, actionable recommendations.",
              },
            ]
          : []),
        {
          question: "What's the difference between the free tools and paid courses?",
          answer:
            "The free tools build consistent daily habits: the risk calculator works without an account, and the trade journal and habit tracker save to your free account. The paid courses provide structured video lessons, strategy frameworks, and the deeper knowledge that turns good habits into a real, testable edge.",
        },
        {
          question: "Will this academy guarantee I pass a funded evaluation?",
          answer:
            "No academy can guarantee your results. Challenges depend on your live execution and discipline. What we guarantee is that you'll understand the rules, have built the right habits, and have a tested strategy before you attempt one.",
        },
        {
          question: "Which prop firms does the curriculum cover?",
          answer:
            "The curriculum is firm-agnostic, covering universal skills and rules that apply across all major evaluation-based prop firms. You'll be prepared regardless of which firm you choose.",
        },
        {
          question: "How long does it take to complete the courses?",
          answer:
            "The core courses take 2-3 weeks at a comfortable pace. The advanced courses add another 4-6 weeks of deeper content. Most students feel evaluation-ready within a month of starting.",
        },
      ],
    },
    finalCta: {
      visible: true,
      eyebrow: "Start Today",
      heading: d
        ? "Your First Funded Account Starts With Knowing Where You Stand"
        : "Your First Funded Account Starts Here",
      body: d
        ? "Take the free diagnostic. No account. No credit card. Just the clearest picture you'll ever get of your evaluation readiness."
        : "Create a free account. No credit card. Free tools and courses that build the skills funded evaluations test.",
      buttonLabel: d ? "Take the Free Diagnostic →" : "Get Started Free →",
      buttonHref: d ? "/diagnostic" : "/signup",
      note: d
        ? "Free forever · 5 minutes · No signup required"
        : "Free forever · No credit card required",
    },
  };
}

/**
 * A link to the diagnostic fails while none is published, so it leads to
 * sign-up instead, whoever wrote it.
 */
export function safeHomePageHref(href: string, diagnosticAvailable: boolean): string {
  if (diagnosticAvailable) return href;
  return /^(\/?#diagnostic|\/diagnostic)(?=$|[/?#])/.test(href) ? "/signup" : href;
}

/** Words written on the old Branding page, used only while the hero's own field is empty. */
export type LegacyHeroCopy = {
  headline: string | null;
  subheadline: string | null;
  primaryLabel: string | null;
  primaryHref: string | null;
};

function pick(value: string | null | undefined, fallback: string): string {
  return value?.trim() ? value.trim() : fallback;
}

function resolveFeatureSection(
  written: HomePageContent["diagnostic"],
  builtIn: ResolvedFeatureSection,
): ResolvedFeatureSection {
  return {
    visible: written.visible,
    badge: pick(written.badge, builtIn.badge),
    heading: pick(written.heading, builtIn.heading),
    body: pick(written.body, builtIn.body),
    bullets: written.bullets ?? builtIn.bullets,
    buttonLabel: pick(written.buttonLabel, builtIn.buttonLabel),
    note: pick(written.note, builtIn.note),
  };
}

/** The words a visitor sees: what the academy wrote, else the built-in words. */
export function resolveHomePage(
  content: HomePageContent | null | undefined,
  diagnosticAvailable: boolean,
  legacy: LegacyHeroCopy = {
    headline: null,
    subheadline: null,
    primaryLabel: null,
    primaryHref: null,
  },
): ResolvedHomePage {
  const written = content ?? EMPTY_CONTENT;
  const builtIn = builtInHomePage(diagnosticAvailable);
  const href = (value: string) => safeHomePageHref(value, diagnosticAvailable);

  const heroHeadline = written.hero.headline ?? legacy.headline;
  const hero: ResolvedHomePage["hero"] = {
    badge: pick(written.hero.badge, builtIn.hero.badge),
    headline: pick(heroHeadline, builtIn.hero.headline),
    // A headline of the academy's own has no built-in second line.
    headlineAccent: heroHeadline?.trim()
      ? (written.hero.headlineAccent?.trim() ?? "")
      : pick(written.hero.headlineAccent, builtIn.hero.headlineAccent),
    subheadline: pick(written.hero.subheadline ?? legacy.subheadline, builtIn.hero.subheadline),
    primaryLabel: pick(written.hero.primaryLabel ?? legacy.primaryLabel, builtIn.hero.primaryLabel),
    primaryHref: href(
      pick(written.hero.primaryHref ?? legacy.primaryHref, builtIn.hero.primaryHref),
    ),
    secondaryLabel: pick(written.hero.secondaryLabel, builtIn.hero.secondaryLabel),
    secondaryHref: href(pick(written.hero.secondaryHref, builtIn.hero.secondaryHref)),
    trustLine: pick(written.hero.trustLine, builtIn.hero.trustLine),
  };

  const steps = (written.howItWorks.steps ?? builtIn.howItWorks.steps).map((step) => ({
    title: step.title,
    body: step.body,
    linkLabel: step.linkLabel?.trim() ? step.linkLabel : null,
    linkHref: step.linkHref ? href(step.linkHref) : null,
  }));

  return {
    noticeBar: {
      visible: written.noticeBar.visible,
      text: pick(written.noticeBar.text, builtIn.noticeBar.text),
      // A link needs both its words and where it goes.
      linkLabel: written.noticeBar.linkHref ? (written.noticeBar.linkLabel ?? "") : "",
      linkHref: written.noticeBar.linkLabel ? href(written.noticeBar.linkHref ?? "") : "",
    },
    whatsapp: {
      visible: written.whatsapp.visible,
      number: written.whatsapp.number ?? "",
      message: pick(written.whatsapp.message, builtIn.whatsapp.message),
    },
    hero,
    stats: {
      visible: written.stats.visible,
      items: written.stats.items ?? builtIn.stats.items,
    },
    howItWorks: {
      visible: written.howItWorks.visible,
      eyebrow: pick(written.howItWorks.eyebrow, builtIn.howItWorks.eyebrow),
      heading: pick(written.howItWorks.heading, builtIn.howItWorks.heading),
      intro: pick(written.howItWorks.intro, builtIn.howItWorks.intro),
      steps,
    },
    // The diagnostic section needs a published diagnostic as well as being on.
    diagnostic: {
      ...resolveFeatureSection(written.diagnostic, builtIn.diagnostic),
      visible: written.diagnostic.visible && diagnosticAvailable,
    },
    tools: resolveFeatureSection(written.tools, builtIn.tools),
    pricing: {
      visible: written.pricing.visible,
      eyebrow: pick(written.pricing.eyebrow, builtIn.pricing.eyebrow),
      heading: pick(written.pricing.heading, builtIn.pricing.heading),
      intro: pick(written.pricing.intro, builtIn.pricing.intro),
      plans: (written.pricing.plans ?? builtIn.pricing.plans).map((plan) => ({
        ...plan,
        buttonHref: href(plan.buttonHref),
      })),
    },
    testimonials: {
      visible: written.testimonials.visible,
      eyebrow: pick(written.testimonials.eyebrow, builtIn.testimonials.eyebrow),
      heading: pick(written.testimonials.heading, builtIn.testimonials.heading),
      items: written.testimonials.items ?? builtIn.testimonials.items,
    },
    whoItsFor: {
      visible: written.whoItsFor.visible,
      eyebrow: pick(written.whoItsFor.eyebrow, builtIn.whoItsFor.eyebrow),
      heading: pick(written.whoItsFor.heading, builtIn.whoItsFor.heading),
      intro: pick(written.whoItsFor.intro, builtIn.whoItsFor.intro),
      items: written.whoItsFor.items ?? builtIn.whoItsFor.items,
    },
    faq: {
      visible: written.faq.visible,
      eyebrow: pick(written.faq.eyebrow, builtIn.faq.eyebrow),
      heading: pick(written.faq.heading, builtIn.faq.heading),
      items: written.faq.items ?? builtIn.faq.items,
    },
    finalCta: {
      visible: written.finalCta.visible,
      eyebrow: pick(written.finalCta.eyebrow, builtIn.finalCta.eyebrow),
      heading: pick(written.finalCta.heading, builtIn.finalCta.heading),
      body: pick(written.finalCta.body, builtIn.finalCta.body),
      buttonLabel: pick(written.finalCta.buttonLabel, builtIn.finalCta.buttonLabel),
      buttonHref: href(pick(written.finalCta.buttonHref, builtIn.finalCta.buttonHref)),
      note: pick(written.finalCta.note, builtIn.finalCta.note),
    },
  };
}

export function homePageSectionVisibility(page: ResolvedHomePage): HomePageSectionVisibility {
  return {
    howItWorks: page.howItWorks.visible && page.howItWorks.steps.length > 0,
    diagnostic: page.diagnostic.visible,
    pricing: page.pricing.visible && page.pricing.plans.length > 0,
    whoItsFor: page.whoItsFor.visible && page.whoItsFor.items.length > 0,
    faq: page.faq.visible && page.faq.items.length > 0,
  };
}

/** The notice bar's words when it's on and has something to say; null otherwise. */
export function homePageNotice(
  page: ResolvedHomePage,
): { text: string; linkLabel: string; linkHref: string } | null {
  const { noticeBar } = page;
  return noticeBar.visible && noticeBar.text.trim() ? noticeBar : null;
}

/**
 * The WhatsApp chat link for a course, or null when the button is off or has
 * no number: the academy's first message with the course named after it.
 */
export function homePageWhatsappHref(page: ResolvedHomePage, courseTitle: string): string | null {
  const { whatsapp } = page;
  if (!whatsapp.visible || !/^\d{8,15}$/.test(whatsapp.number)) return null;
  const text = `${whatsapp.message.trim()} (${courseTitle})`;
  return `https://wa.me/${whatsapp.number}?text=${encodeURIComponent(text)}`;
}

/** Before the words were editable: the sections that showed, pricing hidden. */
export const DEFAULT_SECTION_VISIBILITY: HomePageSectionVisibility = {
  howItWorks: true,
  diagnostic: false,
  pricing: false,
  whoItsFor: true,
  faq: true,
};
