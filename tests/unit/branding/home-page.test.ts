import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  HomePageContentSchema,
  HomePageHrefSchema,
  UpdateHomePageRequestSchema,
} from "@atlas/domain-branding/schemas/home-page";
import { resolveHomePageContent } from "@atlas/domain-branding/utils/public-landing-projection";

const { getTenantBrandingMock, upsertTenantBrandingDraftMock } = vi.hoisted(() => ({
  getTenantBrandingMock: vi.fn(),
  upsertTenantBrandingDraftMock: vi.fn(),
}));

vi.mock("@atlas/domain-branding/repositories/branding.repository", () => ({
  getTenantBranding: (...args: unknown[]) => getTenantBrandingMock(...args),
  upsertTenantBrandingDraft: (...args: unknown[]) => upsertTenantBrandingDraftMock(...args),
}));

import {
  getHomePageContent,
  updateHomePageContent,
} from "@atlas/domain-branding/services/home-page.service";

const tx = {} as Parameters<typeof getHomePageContent>[0];

function brandingRow(copy: Record<string, unknown> | null) {
  return { public_landing_copy_json: copy };
}

describe("home page words schema", () => {
  it("fills every field with null, pricing off, the rest on", () => {
    const content = HomePageContentSchema.parse({});
    expect(content.hero.headline).toBeNull();
    expect(content.faq.items).toBeNull();
    expect(content.pricing.visible).toBe(false);
    expect(content.faq.visible).toBe(true);
  });

  it("stores empty words as null, so the built-in words show", () => {
    const content = UpdateHomePageRequestSchema.parse({
      hero: { headline: "   ", primaryHref: "" },
    });
    expect(content.hero.headline).toBeNull();
    expect(content.hero.primaryHref).toBeNull();
  });

  it("accepts site pages, sections, web and email addresses as links", () => {
    for (const href of ["/courses", "#faq", "/#faq", "https://example.com/a", "mailto:a@b.co"]) {
      expect(HomePageHrefSchema.safeParse(href).success).toBe(true);
    }
  });

  it("refuses links that run script or leave the site without a scheme", () => {
    for (const href of ["javascript:alert(1)", "//evil.example", "data:text/html,x", "courses"]) {
      expect(HomePageHrefSchema.safeParse(href).success).toBe(false);
    }
  });

  it("refuses a list item without its required words", () => {
    const result = UpdateHomePageRequestSchema.safeParse({
      faq: { items: [{ question: "Is it free?", answer: "" }] },
    });
    expect(result.success).toBe(false);
  });
});

describe("resolveHomePageContent", () => {
  it("falls back to built-in words when nothing or something unreadable is stored", () => {
    expect(resolveHomePageContent(null).hero.headline).toBeNull();
    expect(resolveHomePageContent({ homePage: "broken" }).faq.items).toBeNull();
    expect(
      resolveHomePageContent({ homePage: { faq: { items: [{ question: 1 }] } } }).faq.items,
    ).toBeNull();
  });

  it("reads the words under the homePage key", () => {
    const content = resolveHomePageContent({
      headline: "Old",
      homePage: { hero: { headline: "New headline" } },
    });
    expect(content.hero.headline).toBe("New headline");
  });
});

describe("home page service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    upsertTenantBrandingDraftMock.mockResolvedValue({});
  });

  it("saves into the draft and keeps About School and the old headline", async () => {
    getTenantBrandingMock.mockResolvedValue(
      brandingRow({ headline: "Old headline", aboutSchool: { schoolName: "Northwind" } }),
    );

    await updateHomePageContent(tx, { faq: { visible: false } });

    expect(upsertTenantBrandingDraftMock).toHaveBeenCalledTimes(1);
    const saved = upsertTenantBrandingDraftMock.mock.calls[0]?.[1] as {
      publicLandingCopy: Record<string, unknown>;
    };
    expect(saved.publicLandingCopy["headline"]).toBe("Old headline");
    expect(saved.publicLandingCopy["aboutSchool"]).toEqual({ schoolName: "Northwind" });
    expect((saved.publicLandingCopy["homePage"] as { faq: { visible: boolean } }).faq.visible).toBe(
      false,
    );
  });

  it("opens on the old Branding page headline before anything is saved here", async () => {
    getTenantBrandingMock.mockResolvedValue(
      brandingRow({
        headline: "Trade calmly",
        subheadline: "Learn the rules first.",
        primaryCta: { label: "Join", href: "/signup" },
      }),
    );

    const content = await getHomePageContent(tx);

    expect(content.hero.headline).toBe("Trade calmly");
    expect(content.hero.subheadline).toBe("Learn the rules first.");
    expect(content.hero.primaryLabel).toBe("Join");
    expect(content.hero.primaryHref).toBe("/signup");
  });

  it("uses only its own words once the home page has been saved", async () => {
    getTenantBrandingMock.mockResolvedValue(
      brandingRow({ headline: "Trade calmly", homePage: { hero: { headline: null } } }),
    );

    const content = await getHomePageContent(tx);

    expect(content.hero.headline).toBeNull();
  });

  it("fails clearly when the academy has no branding row", async () => {
    getTenantBrandingMock.mockResolvedValue(null);
    await expect(getHomePageContent(tx)).rejects.toThrow("BRANDING_NOT_FOUND");
  });
});
