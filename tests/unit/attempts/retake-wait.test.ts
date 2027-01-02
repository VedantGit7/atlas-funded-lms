import { describe, expect, it } from "vitest";
import {
  extractAssessmentConfig,
  nextAttemptAllowedAt,
} from "../../../backend/apps/api/src/server/assessments/assessments.repository";
import { AssessmentConfigSchema } from "../../../backend/apps/api/src/server/assessments/schemas";
import {
  attemptRetakeTooSoon,
  describeWait,
} from "../../../backend/apps/api/src/server/attempts/attempts.errors";
import { describeRetakeWait } from "../../../frontend/apps/web/src/features/assessments/lib/use-retake-wait";

const HOUR = 3_600_000;

describe("retake wait setting", () => {
  it("is off unless the quiz sets whole hours up to 30 days", () => {
    expect(AssessmentConfigSchema.parse({}).retakeWaitHours).toBe(0);
    expect(AssessmentConfigSchema.parse({ retakeWaitHours: 24 }).retakeWaitHours).toBe(24);
    expect(AssessmentConfigSchema.safeParse({ retakeWaitHours: 721 }).success).toBe(false);
    expect(AssessmentConfigSchema.safeParse({ retakeWaitHours: 1.5 }).success).toBe(false);
  });

  it("reads stored settings safely", () => {
    expect(extractAssessmentConfig({}).retakeWaitHours).toBe(0);
    expect(extractAssessmentConfig({ retakeWaitHours: 12 }).retakeWaitHours).toBe(12);
    expect(extractAssessmentConfig({ retakeWaitHours: -3 }).retakeWaitHours).toBe(0);
    expect(extractAssessmentConfig({ retakeWaitHours: "24" }).retakeWaitHours).toBe(0);
    expect(extractAssessmentConfig({ retakeWaitHours: 5000 }).retakeWaitHours).toBe(720);
  });
});

describe("nextAttemptAllowedAt", () => {
  const now = new Date("2027-01-02T12:00:00Z");

  it("lets the learner start when there's no wait or no finished attempt", () => {
    expect(nextAttemptAllowedAt({ retakeWaitHours: 0 }, new Date(now.getTime() - HOUR), now)).toBe(
      null,
    );
    expect(nextAttemptAllowedAt({ retakeWaitHours: 24 }, null, now)).toBe(null);
  });

  it("asks them to wait until the hours have passed since the last attempt", () => {
    const finished = new Date(now.getTime() - 2 * HOUR);
    expect(nextAttemptAllowedAt({ retakeWaitHours: 24 }, finished, now)?.toISOString()).toBe(
      "2027-01-03T10:00:00.000Z",
    );
    expect(nextAttemptAllowedAt({ retakeWaitHours: 2 }, finished, now)).toBe(null);
  });
});

describe("wait wording", () => {
  it("says hours and minutes, rounded up to the minute", () => {
    expect(describeWait(30)).toBe("1 minute");
    expect(describeWait(59 * 60)).toBe("59 minutes");
    expect(describeWait(3600)).toBe("1 hour");
    expect(describeWait(3 * 3600 + 5 * 60)).toBe("3 hours 5 minutes");
    expect(describeRetakeWait(3 * HOUR + 5 * 60_000)).toBe("3 hours 5 minutes");
  });

  it("refuses a start too soon with the time left and a retry hint", () => {
    const now = new Date("2027-01-02T12:00:00Z");
    const error = attemptRetakeTooSoon(new Date(now.getTime() + 90 * 60_000), now);
    expect(error.status).toBe(409);
    expect(error.message).toContain("1 hour 30 minutes");
    expect(error.retryAfterSeconds).toBe(5400);
  });
});
