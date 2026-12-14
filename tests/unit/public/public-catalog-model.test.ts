import { describe, expect, it } from "vitest";
import {
  plainTextExcerpt,
  publicCatalogHref,
  publicCourseFacts,
  publicCourseHref,
  publicCoursePrice,
  publicPlanName,
  publicSigninHref,
  publicSignupHref,
  readPublicPlan,
} from "../../../frontend/apps/web/src/features/public/components/catalog/public-catalog-model";

// S1.10: the public catalogue keeps the plan a visitor picked on the pricing
// section on every link, through to sign-up.
describe("public catalogue links", () => {
  it("reads only the known plans", () => {
    expect(readPublicPlan("pro")).toBe("pro");
    expect(readPublicPlan(["foundation", "pro"])).toBe("foundation");
    expect(readPublicPlan("enterprise")).toBeNull();
    expect(readPublicPlan(undefined)).toBeNull();
    expect(publicPlanName("foundation")).toBe("Foundation");
  });

  it("carries the plan and the search on catalogue links", () => {
    expect(publicCatalogHref(null)).toBe("/courses");
    expect(publicCatalogHref("pro", { q: "risk", sort: "newest", cursor: null })).toBe(
      "/courses?q=risk&sort=newest&plan=pro",
    );
    expect(publicCourseHref("c1", "foundation")).toBe("/courses/c1?plan=foundation");
    expect(publicCourseHref("c1", null)).toBe("/courses/c1");
  });

  it("sends sign-up and sign-in back to the course", () => {
    expect(publicSignupHref("c1", "pro")).toBe("/signup?plan=pro&next=%2Fcourses%2Fc1");
    expect(publicSignupHref("c1", null)).toBe("/signup?next=%2Fcourses%2Fc1");
    expect(publicSigninHref("c1")).toBe("/login?next=%2Fcourses%2Fc1");
  });
});

describe("public course price and facts", () => {
  it("shows free courses as free", () => {
    const free = {
      accessTier: "FREE" as const,
      priceCents: 9900,
      currency: "INR",
      compareAtPriceCents: null,
    };
    expect(publicCoursePrice(free)).toEqual({ label: "Free", compareAt: null, free: true });
    expect(publicCoursePrice({ ...free, accessTier: "PAID", priceCents: null }).free).toBe(true);
    expect(publicCoursePrice({ ...free, compareAtPriceCents: 5000 })).toMatchObject({
      label: "Free",
      compareAt: expect.stringContaining("50") as string,
    });
    expect(publicCoursePrice({ ...free, compareAtPriceCents: 0 }).compareAt).toBeNull();
  });

  it("shows a crossed-out price only when it is higher", () => {
    const paid = {
      accessTier: "PAID" as const,
      priceCents: 199900,
      currency: "INR",
      compareAtPriceCents: 299900,
    };
    const price = publicCoursePrice(paid);
    expect(price.free).toBe(false);
    expect(price.label).toContain("1,999");
    expect(price.compareAt).toContain("2,999");
    expect(publicCoursePrice({ ...paid, compareAtPriceCents: 100000 }).compareAt).toBeNull();
  });

  it("lists only the facts a course has", () => {
    expect(publicCourseFacts({ level: "beginner", lessonCount: 1, durationSeconds: null })).toEqual(
      ["Beginner", "1 lesson"],
    );
    expect(publicCourseFacts({ level: null, lessonCount: 0, durationSeconds: null })).toEqual([]);
    expect(publicCourseFacts({ level: null, lessonCount: 12, durationSeconds: 6000 })).toHaveLength(
      2,
    );
  });

  it("turns a markdown description into one plain line", () => {
    expect(
      plainTextExcerpt("## Learn\n\n- **every** lesson [type](https://x.test)\n![img](a.png)"),
    ).toBe("Learn every lesson type");
    expect(plainTextExcerpt("  ")).toBeNull();
    expect(plainTextExcerpt(null)).toBeNull();
  });
});
