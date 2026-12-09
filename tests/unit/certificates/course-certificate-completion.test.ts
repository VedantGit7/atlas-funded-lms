import { describe, expect, it } from "vitest";
import {
  evaluateCourseCertificateEligibility,
  meetsCompletionCriteria,
  parseCourseCertificateSettings,
} from "../../../backend/apps/api/src/server/certificates/course-certificate-eligibility";

/** Owner, 9 Dec: a course with no completion % set issued its certificate after one lesson. */

describe("course certificate completion criteria", () => {
  it("needs the whole course when no percentage is set", () => {
    expect(meetsCompletionCriteria(8, null)).toBe(false);
    expect(meetsCompletionCriteria(99, null)).toBe(false);
    expect(meetsCompletionCriteria(100, null)).toBe(true);
  });

  it("uses the percentage the course sets", () => {
    expect(meetsCompletionCriteria(79, 80)).toBe(false);
    expect(meetsCompletionCriteria(80, 80)).toBe(true);
    expect(meetsCompletionCriteria(0, 0)).toBe(true);
  });

  it("doesn't issue after the first lesson of a course with an empty field", () => {
    const settings = {
      ...parseCourseCertificateSettings({}),
      enabled: true,
      completionCriteriaPercent: null,
    };
    const base = {
      settings,
      courseStatus: "PUBLISHED",
      attemptsByAssessmentId: new Map(),
      assessmentIdByLessonId: new Map(),
      hasTemplate: true,
    };

    expect(evaluateCourseCertificateEligibility({ ...base, completionPercent: 8 })).toEqual({
      eligible: false,
      reason: "COMPLETION_BELOW_CRITERIA",
    });
    expect(evaluateCourseCertificateEligibility({ ...base, completionPercent: 100 })).toEqual({
      eligible: true,
    });
  });
});
