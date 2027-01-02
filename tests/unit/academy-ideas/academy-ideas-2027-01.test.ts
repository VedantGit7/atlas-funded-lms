import { describe, expect, it } from "vitest";
import {
  leadSignalsOf,
  mergeLeadMetadata,
  readLeadMetadata,
} from "../../../backend/apps/api/src/server/marketing-forms/lead-signals";
import {
  glossarySlugOf,
  termOfTheDayIndex,
} from "../../../backend/apps/api/src/server/glossary/glossary.service";
import {
  describeRewardDiscount,
  rewardCouponEndsAt,
} from "../../../backend/apps/api/src/server/sales-coupons/reward-coupons.service";
import { certificateScoreText } from "../../../backend/apps/api/src/server/certificates/certificate-merge-data";
import { certificateTestScore } from "../../../backend/apps/api/src/server/certificates/course-certificate-issuance.service";
import { payloadScorePercent } from "../../../backend/apps/api/src/server/automation/automation.registry";
import { evaluateGateState } from "../../../backend/apps/api/src/server/learning-paths/path-gate.service";
import { seatDecisionMessage } from "../../../backend/apps/api/src/server/batch-seats/batch-seats.service";
import {
  BATCH_SEAT_EMAIL_REQUESTED_EVENT,
  buildBatchSeatEmail,
} from "../../../backend/apps/api/src/server/batch-seats/batch-seat-email";
import { APPROVED_EVENT_TYPES } from "../../../backend/packages/events/src/event-types";
import {
  readScorecardSettings,
  scorecardAverage,
  scorecardPassed,
} from "../../../backend/apps/api/src/server/batch-scorecards/batch-scorecards.service";
import { shownNameOf } from "../../../backend/apps/api/src/server/results-wall/results-wall.service";
import { shownNameOf as webShownNameOf } from "../../../frontend/apps/web/src/features/results-wall/results-wall-model";
import { criterionKeyOf } from "../../../frontend/apps/web/src/features/admin/domain/BatchScorecardPanel";
import type { FormField } from "../../../backend/apps/api/src/server/marketing-forms/marketing-forms.repository";

/**
 * The pure rules behind the competitor-plan features built 2-3 January 2027
 * (docs/plans/academy-ideas-from-competitors-2027-01-02.md).
 */

describe("lead signals (#4)", () => {
  const fields = [
    {
      key: "experience",
      optionTags: { beginner: "beginner", pro: "experienced" },
      followUpOptions: ["Call me"],
    },
    { key: "contact", optionTags: {}, followUpOptions: ["Call me"] },
  ] as unknown as FormField[];

  it("collects tags from chosen options and spots a call-back request", () => {
    expect(leadSignalsOf(fields, { experience: "beginner", contact: ["Call me"] })).toEqual({
      tags: ["beginner"],
      wantsCallBack: true,
    });
    expect(leadSignalsOf(fields, { experience: "other" })).toEqual({
      tags: [],
      wantsCallBack: false,
    });
  });

  it("adds tags up and keeps an open call-back open", () => {
    const now = new Date("2027-01-03T10:00:00Z");
    const first = mergeLeadMetadata(
      null,
      { answers: {}, kind: "lead", tags: ["a"], wantsCallBack: true },
      now,
    );
    const second = mergeLeadMetadata(
      first,
      { answers: {}, kind: "lead", tags: ["b", "a"], wantsCallBack: true },
      new Date("2027-01-04T10:00:00Z"),
    );
    const read = readLeadMetadata(second);
    expect(read.tags).toEqual(["a", "b"]);
    expect(read.followUp).toEqual({ status: "open", requestedAt: now.toISOString(), doneAt: null });
  });
});

describe("glossary (#3)", () => {
  it("makes a page address from a term", () => {
    expect(glossarySlugOf("Stop-loss order")).toBe("stop-loss-order");
    expect(glossarySlugOf("  Risk/Reward (R:R)  ")).toBe("risk-reward-r-r");
    expect(glossarySlugOf("Café")).toBe("cafe");
    expect(glossarySlugOf("!!!")).toBe("");
  });

  it("picks the same term all day and moves on one a day", () => {
    const day = new Date("2027-01-03T00:00:00Z");
    const later = new Date("2027-01-03T23:59:00Z");
    const next = new Date("2027-01-04T00:00:00Z");
    expect(termOfTheDayIndex(5, day)).toBe(termOfTheDayIndex(5, later));
    expect(termOfTheDayIndex(5, next)).toBe((termOfTheDayIndex(5, day) + 1) % 5);
    expect(termOfTheDayIndex(0, day)).toBe(-1);
  });
});

describe("reward coupons (#16)", () => {
  it("describes the discount", () => {
    expect(
      describeRewardDiscount({ discountType: "PERCENT", discountValue: 20, currency: "USD" }),
    ).toBe("20% off");
    expect(
      describeRewardDiscount({
        discountType: "PERCENT",
        discountValue: 20,
        currency: "USD",
        maxDiscountCents: 5000,
      }),
    ).toBe("20% off (up to $50.00)");
    expect(
      describeRewardDiscount({ discountType: "FIXED", discountValue: 1500, currency: "USD" }),
    ).toBe("$15.00 off");
  });

  it("ends at the end of the last day", () => {
    const end = rewardCouponEndsAt(new Date("2027-01-03T10:15:00Z"), 14);
    expect(end.toISOString()).toBe("2027-01-17T23:59:59.000Z");
  });

  it("ends at midnight in the academy's time zone", () => {
    // India: 23:59:59 on 17 Jan is 18:29:59 UTC.
    const india = rewardCouponEndsAt(new Date("2027-01-03T10:15:00Z"), 14, "Asia/Kolkata");
    expect(india.toISOString()).toBe("2027-01-17T18:29:59.000Z");
    // Late evening in India is already the next day there.
    const lateEvening = rewardCouponEndsAt(new Date("2027-01-03T20:00:00Z"), 1, "Asia/Kolkata");
    expect(lateEvening.toISOString()).toBe("2027-01-05T18:29:59.000Z");
    // New York in summer (UTC-4), across no change.
    const newYork = rewardCouponEndsAt(new Date("2027-07-01T12:00:00Z"), 2, "America/New_York");
    expect(newYork.toISOString()).toBe("2027-07-04T03:59:59.000Z");
  });
});

describe("score on certificates (#15)", () => {
  const tests = [{ lessonId: "l1" }, { lessonId: "l2" }];
  const assessments = new Map([
    ["l1", "a1"],
    ["l2", "a2"],
  ]);

  it("averages the best score on each test", () => {
    const attempts = new Map([
      ["a1", [{ scorePercent: 60 }, { scorePercent: 90 }]],
      ["a2", [{ scorePercent: 77 }]],
    ]);
    expect(certificateTestScore(tests, assessments, attempts)).toBe(84);
  });

  it("has no score without tests or with a test never taken", () => {
    expect(certificateTestScore([], assessments, new Map())).toBeNull();
    expect(
      certificateTestScore(tests, assessments, new Map([["a1", [{ scorePercent: 90 }]]])),
    ).toBeNull();
  });

  it("takes the score from the event that gave the certificate", () => {
    expect(payloadScorePercent({ scorePercent: 85 })).toBe(85);
    expect(payloadScorePercent({ scorePercent: null })).toBeUndefined();
    expect(payloadScorePercent({ scorePercent: 140 })).toBeUndefined();
    expect(payloadScorePercent({})).toBeUndefined();
  });

  it("prints a whole percent, or nothing", () => {
    expect(certificateScoreText({ score: 84.4 })).toBe("84%");
    expect(certificateScoreText({ score: 120 })).toBe("");
    expect(certificateScoreText(null)).toBe("");
    expect(certificateScoreText({ score: "84" })).toBe("");
  });
});

describe("final test step (#11)", () => {
  const base = {
    membershipId: "m",
    stepId: "s",
    stepPosition: 3,
    stepRefId: null,
    previousStepCompleted: true,
    assessmentPassed: false,
    competencyBandSatisfied: false,
    manualApproved: false,
    timeGateSatisfied: false,
  };

  it("opens only once every earlier step is done", () => {
    expect(
      evaluateGateState("all_previous_steps_completed", {
        ...base,
        allPreviousStepsCompleted: false,
      }),
    ).toBe("locked");
    expect(evaluateGateState("all_previous_steps_completed", base)).toBe("locked");
    expect(
      evaluateGateState("all_previous_steps_completed", {
        ...base,
        allPreviousStepsCompleted: true,
      }),
    ).toBe("satisfied");
  });
});

describe("batch seats (#18)", () => {
  it("tells the learner the decision", () => {
    expect(
      seatDecisionMessage({
        approved: true,
        batchName: "January batch",
        startsOn: "10 Jan 2027",
        note: null,
      }),
    ).toEqual({
      outcome: "You have a seat",
      message: "Your seat in January batch is confirmed. It starts on 10 Jan 2027.",
    });
    expect(
      seatDecisionMessage({
        approved: false,
        batchName: "January batch",
        startsOn: null,
        note: null,
      }).message,
    ).toBe(
      "We couldn't offer you a seat in January batch. You're welcome to ask for a later batch.",
    );
    expect(
      seatDecisionMessage({
        approved: false,
        batchName: "B",
        startsOn: null,
        note: "Full this time.",
      }).message,
    ).toBe("We couldn't offer you a seat in B. Full this time.");
  });
});

describe("class scorecards (#20)", () => {
  const criteria = [{ key: "risk" }, { key: "plan" }];

  it("averages only once every criterion has a mark", () => {
    expect(scorecardAverage(criteria, { risk: { score: 8 } })).toEqual({
      average: null,
      markedCount: 1,
    });
    expect(scorecardAverage(criteria, { risk: { score: 8 }, plan: { score: 6.5 } })).toEqual({
      average: 7.3,
      markedCount: 2,
    });
    expect(scorecardAverage([], {})).toEqual({ average: null, markedCount: 0 });
  });

  it("passes at or above the pass mark", () => {
    expect(scorecardPassed(7, 7)).toBe(true);
    expect(scorecardPassed(6.9, 7)).toBe(false);
    expect(scorecardPassed(null, 0)).toBe(false);
  });

  it("reads settings from the batch, ignoring broken ones", () => {
    const settings = { criteria: [{ key: "risk", label: "Risk management" }], passMark: 7 };
    expect(readScorecardSettings({ scorecard: settings })).toMatchObject({ passMark: 7 });
    expect(readScorecardSettings({ scorecard: { criteria: [], passMark: 7 } })).toBeNull();
    expect(readScorecardSettings(null)).toBeNull();
  });

  it("makes a criterion key from its label", () => {
    expect(criterionKeyOf("Risk management")).toBe("risk-management");
    expect(criterionKeyOf("  Trade plan & journal! ")).toBe("trade-plan-journal");
  });
});

describe("results wall names (#17)", () => {
  it("shows the name the learner chose", () => {
    expect(shownNameOf("Priya Nair Sharma", "full")).toBe("Priya Nair Sharma");
    expect(shownNameOf("Priya Nair", "first_name")).toBe("Priya");
    expect(shownNameOf("priya nair", "initials")).toBe("P. N.");
    expect(shownNameOf("Priya Nair", "anonymous")).toBe("A learner");
    expect(shownNameOf(null, "full")).toBe("A learner");
    expect(shownNameOf("   ", "initials")).toBe("A learner");
  });

  it("matches on the web and the server", () => {
    for (const mode of ["full", "first_name", "initials", "anonymous"] as const) {
      expect(webShownNameOf("Arjun Mehta", mode)).toBe(shownNameOf("Arjun Mehta", mode));
    }
  });
});

describe("seat decision email for applicants without an account (#19)", () => {
  it("is an approved event type", () => {
    expect(APPROVED_EVENT_TYPES.has(BATCH_SEAT_EMAIL_REQUESTED_EVENT)).toBe(true);
  });

  it("carries the decision words and escapes what the applicant typed", () => {
    const words = seatDecisionMessage({
      approved: false,
      batchName: "January <cohort>",
      startsOn: null,
      note: null,
    });
    const email = buildBatchSeatEmail({
      academyName: "Harbour Trading School",
      recipientName: "Priya <b>",
      outcome: words.outcome,
      message: words.message,
    });
    expect(email.subject).toBe("No seat this time: Harbour Trading School");
    expect(email.html).toContain("Hi Priya &lt;b&gt;,");
    expect(email.html).toContain("January &lt;cohort&gt;");
    expect(email.html).not.toContain("<cohort>");
  });
});
