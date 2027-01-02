import { describe, expect, it } from "vitest";
import { HomePageContentSchema } from "@atlas/contracts/domain-branding/schemas/home-page";
import {
  builtInHomePage,
  homePageSectionVisibility,
  resolveHomePage,
  safeHomePageHref,
} from "../../../frontend/apps/web/src/features/public/components/landing/home-page-content";
import {
  toForm,
  toPayload,
} from "../../../frontend/apps/web/src/app/admin/branding/_components/home-page-form";

const empty = HomePageContentSchema.parse({});

describe("resolveHomePage", () => {
  it("shows the built-in words when nothing is written", () => {
    // Without a published diagnostic its section stays hidden even when on.
    expect(resolveHomePage(undefined, false)).toEqual({
      ...builtInHomePage(false),
      diagnostic: { ...builtInHomePage(false).diagnostic, visible: false },
    });
    expect(resolveHomePage(empty, true)).toEqual({
      ...builtInHomePage(true),
      diagnostic: { ...builtInHomePage(true).diagnostic, visible: true },
    });
  });

  it("sends diagnostic buttons to sign-up while no diagnostic is published", () => {
    const page = resolveHomePage(
      HomePageContentSchema.parse({
        hero: { primaryHref: "/diagnostic" },
        finalCta: { buttonHref: "/#diagnostic" },
      }),
      false,
    );
    expect(page.hero.primaryHref).toBe("/signup");
    expect(page.finalCta.buttonHref).toBe("/signup");
    expect(page.diagnostic.visible).toBe(false);
  });

  it("keeps other links as written", () => {
    expect(safeHomePageHref("/diagnostics-guide", false)).toBe("/diagnostics-guide");
    expect(safeHomePageHref("/diagnostic", true)).toBe("/diagnostic");
    expect(safeHomePageHref("/diagnostic?x=1", false)).toBe("/signup");
  });

  it("drops the built-in second line under a headline of the academy's own", () => {
    const page = resolveHomePage(
      HomePageContentSchema.parse({ hero: { headline: "Trade calmly" } }),
      false,
    );
    expect(page.hero.headline).toBe("Trade calmly");
    expect(page.hero.headlineAccent).toBe("");
  });

  it("uses a headline from the old Branding page until the hero has its own", () => {
    const legacy = {
      headline: "Old headline",
      subheadline: null,
      primaryLabel: null,
      primaryHref: null,
    };
    expect(resolveHomePage(empty, false, legacy).hero.headline).toBe("Old headline");
    const own = HomePageContentSchema.parse({ hero: { headline: "New" } });
    expect(resolveHomePage(own, false, legacy).hero.headline).toBe("New");
  });

  it("leaves switched-off and empty sections out of the menu", () => {
    const page = resolveHomePage(
      HomePageContentSchema.parse({
        faq: { visible: false },
        whoItsFor: { items: [] },
        pricing: { visible: true },
      }),
      false,
    );
    expect(homePageSectionVisibility(page)).toEqual({
      howItWorks: true,
      diagnostic: false,
      pricing: true,
      whoItsFor: false,
      faq: false,
    });
  });
});

describe("home page editor form", () => {
  it("saves untouched built-in words as null", () => {
    const builtIn = builtInHomePage(false);
    const payload = HomePageContentSchema.parse(toPayload(toForm(empty, builtIn), builtIn));
    expect(payload).toEqual(empty);
  });

  it("saves only the words that changed", () => {
    const builtIn = builtInHomePage(false);
    const form = toForm(empty, builtIn);
    form.faq.heading = "Questions traders ask";
    form.faq.items = form.faq.items.slice(0, 2);
    const payload = HomePageContentSchema.parse(toPayload(form, builtIn));
    expect(payload.faq.heading).toBe("Questions traders ask");
    expect(payload.faq.items).toHaveLength(2);
    expect(payload.faq.eyebrow).toBeNull();
    expect(payload.hero.headline).toBeNull();
  });

  it("keeps the second headline line shown in the form with a new headline", () => {
    const builtIn = builtInHomePage(false);
    const form = toForm(empty, builtIn);
    form.hero.headline = "Pass your evaluation";
    const payload = HomePageContentSchema.parse(toPayload(form, builtIn));
    expect(payload.hero.headline).toBe("Pass your evaluation");
    expect(payload.hero.headlineAccent).toBe(builtIn.hero.headlineAccent);
    expect(resolveHomePage(payload, false).hero.headlineAccent).toBe(builtIn.hero.headlineAccent);
  });

  it("round-trips saved words back into the form", () => {
    const builtIn = builtInHomePage(true);
    const saved = HomePageContentSchema.parse({
      hero: { headline: "One line only", headlineAccent: null },
      testimonials: { visible: false },
    });
    const form = toForm(saved, builtIn);
    expect(form.hero.headlineAccent).toBe("");
    expect(form.testimonials.visible).toBe(false);
    expect(HomePageContentSchema.parse(toPayload(form, builtIn))).toEqual(saved);
  });
});
