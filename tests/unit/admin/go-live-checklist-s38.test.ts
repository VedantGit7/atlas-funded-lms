import { describe, expect, it } from "vitest";
import {
  GO_LIVE_GROUPS,
  GO_LIVE_ITEM_KEYS,
  countCompleted,
  isDevelopmentHost,
} from "../../../backend/apps/api/src/server/admin/go-live-checklist.contract";

/** QA remediation S3.8 (review 1 6.1; review 2 4.4): the go-live checklist's rules. */

describe("go-live checklist rules", () => {
  it("covers the setup gaps both reviews found, in four groups", () => {
    expect([...GO_LIVE_ITEM_KEYS]).toEqual([
      "academy_details",
      "logo",
      "time_zone",
      "domain",
      "home_currency",
      "pricing_model",
      "payment_gateway",
      "invoice",
      "email_sender",
      "seo",
      "legal",
      "courses_live",
    ]);
    expect(GO_LIVE_GROUPS.map((group) => group.title)).toEqual([
      "Your academy",
      "Payments",
      "Email",
      "Being found",
    ]);
  });

  it("counts done, skipped and not-needed items as complete", () => {
    expect(
      countCompleted([
        { status: "done" },
        { status: "todo" },
        { status: "skipped" },
        { status: "not_needed" },
      ]),
    ).toBe(3);
  });

  it("spots addresses only the build team uses", () => {
    for (const host of [
      "localhost",
      "academy.localhost",
      "academy.localhost.test",
      "atlas-git-main.vercel.app",
      "abc.ngrok-free.app",
      "random.trycloudflare.com",
      "10.0.0.5",
    ]) {
      expect(isDevelopmentHost(host)).toBe(true);
    }
    for (const host of ["learn.myschool.com", "staging-learn.myschool.com", "learn.example.in"]) {
      expect(isDevelopmentHost(host)).toBe(false);
    }
  });
});
