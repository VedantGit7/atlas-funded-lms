import { describe, expect, it } from "vitest";
import {
  assertCourseArchivable,
  assertCourseContentEditable,
  assertCourseEditable,
  assertCoursePublishable,
  assertModuleEditable,
  validateModulePositions,
} from "../../../backend/apps/api/src/server/courses/course-state-guards";

describe("course state guards", () => {
  // A live course's settings and price can change without taking it offline;
  // review and archive still lock them (S0.3 finding, 8 Dec batch).
  it("allows settings on draft and live courses, not in review or archived", () => {
    expect(() => assertCourseEditable("DRAFT")).not.toThrow();
    expect(() => assertCourseEditable("PUBLISHED")).not.toThrow();
    expect(() => assertCourseEditable("REVIEW")).toThrow(/in review/);
    expect(() => assertCourseEditable("ARCHIVED")).toThrow(/archived/);
  });

  it("blocks publish unless draft", () => {
    expect(() => assertCoursePublishable("PUBLISHED")).toThrow();
  });

  it("blocks archiving published courses with active enrollments", () => {
    expect(() => assertCourseArchivable("PUBLISHED", true)).toThrow();
    expect(() => assertCourseArchivable("DRAFT", false)).not.toThrow();
  });

  it("lets sections and lessons change in draft and live courses, not in review or archive", () => {
    expect(() => assertModuleEditable("DRAFT")).not.toThrow();
    expect(() => assertModuleEditable("PUBLISHED")).not.toThrow();
    expect(() => assertModuleEditable("REVIEW")).toThrow(/in review/);
    expect(() => assertCourseContentEditable("ARCHIVED")).toThrow(/archived/);
  });

  it("accepts empty module list positions", () => {
    expect(() => validateModulePositions([])).not.toThrow();
  });
});
