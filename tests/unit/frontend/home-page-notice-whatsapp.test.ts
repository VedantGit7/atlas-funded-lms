import { describe, expect, it } from "vitest";
import { HomePageContentSchema } from "@atlas/contracts/domain-branding/schemas/home-page";
import {
  homePageNotice,
  homePageWhatsappHref,
  resolveHomePage,
} from "../../../frontend/apps/web/src/features/public/components/landing/home-page-content";

function page(content: Record<string, unknown>) {
  return resolveHomePage(HomePageContentSchema.parse(content), false);
}

describe("notice bar", () => {
  it("is off until the academy turns it on", () => {
    expect(homePageNotice(page({}))).toBe(null);
  });

  it("shows the built-in words, or the academy's, when on", () => {
    expect(homePageNotice(page({ noticeBar: { visible: true } }))?.text).toContain("simulated");
    expect(
      homePageNotice(page({ noticeBar: { visible: true, text: "Demo accounts only." } }))?.text,
    ).toBe("Demo accounts only.");
  });

  it("shows a link only when it has words and somewhere to go", () => {
    const withBoth = homePageNotice(
      page({ noticeBar: { visible: true, linkLabel: "Learn more", linkHref: "/risk" } }),
    );
    expect(withBoth).toMatchObject({ linkLabel: "Learn more", linkHref: "/risk" });
    const labelOnly = homePageNotice(
      page({ noticeBar: { visible: true, linkLabel: "Learn more" } }),
    );
    expect(labelOnly).toMatchObject({ linkLabel: "", linkHref: "" });
  });

  it("refuses links that could run script", () => {
    expect(
      HomePageContentSchema.safeParse({ noticeBar: { linkHref: "javascript:alert(1)" } }).success,
    ).toBe(false);
  });
});

describe("WhatsApp chat button", () => {
  it("is off until turned on with a number", () => {
    expect(homePageWhatsappHref(page({}), "Risk basics")).toBe(null);
    expect(homePageWhatsappHref(page({ whatsapp: { visible: true } }), "Risk basics")).toBe(null);
  });

  it("stores the number as digits and names the course in the message", () => {
    const content = HomePageContentSchema.parse({
      whatsapp: { visible: true, number: "+91 98765-43210" },
    });
    expect(content.whatsapp.number).toBe("919876543210");
    const href = homePageWhatsappHref(resolveHomePage(content, false), "Risk basics");
    expect(href).toBe(
      `https://wa.me/919876543210?text=${encodeURIComponent("Hi, I have a question about a course. (Risk basics)")}`,
    );
  });

  it("rejects a number that isn't one and keeps an empty one empty", () => {
    expect(HomePageContentSchema.safeParse({ whatsapp: { number: "12ab" } }).success).toBe(false);
    expect(HomePageContentSchema.parse({ whatsapp: { number: "" } }).whatsapp.number).toBe(null);
  });
});
