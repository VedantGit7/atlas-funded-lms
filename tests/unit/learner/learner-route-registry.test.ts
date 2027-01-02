import { describe, expect, it } from "vitest";
import {
  LEARNER_ROUTE_REGISTRY,
  getLearnerRouteByScreenId,
  listLearnerScreenIds,
} from "../../../frontend/apps/web/src/features/learner/learner-route-registry";

describe("learner route registry", () => {
  it("defines exact L1-L42 contract registry", () => {
    const screenIds = listLearnerScreenIds();
    expect(screenIds).toHaveLength(42);
    expect(screenIds[0]).toBe("L1");
    expect(screenIds[41]).toBe("L42");
  });

  it("maps known screens to approved paths", () => {
    expect(getLearnerRouteByScreenId("L1").pathPattern).toBe("/");
    expect(getLearnerRouteByScreenId("L21").pathPattern).toBe("/resources");
    expect(getLearnerRouteByScreenId("L24").pathPattern).toBe("/profile");
    expect(getLearnerRouteByScreenId("L25").pathPattern).toBe("/settings");
    expect(getLearnerRouteByScreenId("L29").pathPattern).toBe("/newsfeed");
    expect(getLearnerRouteByScreenId("L30").pathPattern).toBe("/newsfeed/:slug");
    expect(getLearnerRouteByScreenId("L31").pathPattern).toBe("/support");
    // The free trading tools (QA review 1 D4).
    expect(getLearnerRouteByScreenId("L32").pathPattern).toBe("/tools");
    expect(getLearnerRouteByScreenId("L33").pathPattern).toBe("/tools/risk-calculator");
    expect(getLearnerRouteByScreenId("L34").pathPattern).toBe("/tools/journal");
    expect(getLearnerRouteByScreenId("L35").pathPattern).toBe("/tools/habits");
    // Trading competitions.
    expect(getLearnerRouteByScreenId("L36").pathPattern).toBe("/competitions");
    expect(getLearnerRouteByScreenId("L38").pathPattern).toBe("/competitions/:id/trade");
    // Saved lessons (competitor plan #9).
    expect(getLearnerRouteByScreenId("L41").pathPattern).toBe("/saved");
    expect(getLearnerRouteByScreenId("L42").pathPattern).toBe("/my-results");
  });

  it("declares route-level entitlements only for approved screens", () => {
    const entitled = LEARNER_ROUTE_REGISTRY.filter((entry) => entry.entitlement);
    expect(entitled.map((entry) => entry.screenId)).toEqual([
      "L14",
      "L15",
      "L16",
      "L17",
      "L18",
      "L19",
      "L20",
      "L36",
      "L37",
      "L38",
      "L39",
      "L40",
    ]);
  });
});
