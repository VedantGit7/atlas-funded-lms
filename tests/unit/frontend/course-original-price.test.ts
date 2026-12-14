import { describe, expect, it } from "vitest";
import { buildMetadataPatch } from "../../../backend/apps/api/src/server/courses/course-authoring.repository";
import { originalPriceCents } from "../../../frontend/apps/web/src/features/courses/course-pricing";
import {
  buildCoursePricingPlansUpdatePayload,
  createDefaultCoursePricingPlan,
} from "../../../frontend/apps/web/src/features/studio/courses/course-pricing-plan-settings";

type StudioCourse = Parameters<typeof buildCoursePricingPlansUpdatePayload>[0];

const course: StudioCourse = {
  id: "00000000-0000-4000-8000-000000000001",
  slug: "course",
  title: "Course",
  description: null,
  status: "PUBLISHED",
  accessTier: "FREE",
  priceCents: null,
  currency: "USD",
  updatedAt: "2026-12-14T00:00:00.000Z",
  createdAt: "2026-12-14T00:00:00.000Z",
};

describe("the crossed-out price of a course", () => {
  it("shows only when it is above what the course costs now", () => {
    const price = (accessTier: "FREE" | "PAID", priceCents: number | null, original: number) =>
      originalPriceCents({ accessTier, priceCents, compareAtPriceCents: original });
    expect(price("FREE", null, 5000)).toBe(5000);
    expect(price("FREE", null, 0)).toBeNull();
    expect(price("PAID", 3000, 5000)).toBe(5000);
    expect(price("PAID", 5000, 5000)).toBeNull();
    expect(originalPriceCents({ accessTier: "FREE", priceCents: null })).toBeNull();
  });

  it("is saved from a free default plan, and removed for a paid one", () => {
    const plan = { ...createDefaultCoursePricingPlan(course), coursePriceCents: 5000 };
    expect(buildCoursePricingPlansUpdatePayload(course, [plan])).toMatchObject({
      accessTier: "FREE",
      priceCents: null,
      compareAtPriceCents: 5000,
    });
    expect(
      buildCoursePricingPlansUpdatePayload(course, [{ ...plan, type: "PAID", priceCents: 3000 }]),
    ).toMatchObject({ priceCents: 3000, compareAtPriceCents: null });
  });

  it("does not survive a change to paid made elsewhere in Studio", () => {
    expect(buildMetadataPatch({ accessTier: "PAID", priceCents: 3000 })).toMatchObject({
      compareAtPriceCents: null,
    });
    expect(buildMetadataPatch({ accessTier: "FREE" })).not.toHaveProperty("compareAtPriceCents");
  });
});
