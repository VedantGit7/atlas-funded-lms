import { describe, expect, it } from "vitest";
import {
  COURSE_LAYOUTS,
  COURSE_LAYOUT_KEYS,
  copyTitle,
  countLayoutLessons,
  findCourseLayout,
  isCourseTemplate,
} from "../../../backend/apps/api/src/server/courses/course-copy.contract";
import { LESSON_TITLE_MAX_LENGTH } from "../../../backend/apps/api/src/server/lessons/lesson-title.contract";
import { studioLessonTypeCreateSchema } from "../../../backend/apps/api/src/server/lessons/lesson-schemas";
import { createCourseBodySchema } from "../../../backend/apps/api/src/server/courses/course-authoring-schemas";

/** QA remediation S3.9: copy names, templates and the ready-made layouts. */

describe("S3.9 course copies and layouts", () => {
  it("names copies without piling up suffixes", () => {
    expect(copyTitle("Risk basics")).toBe("Risk basics (copy)");
    expect(copyTitle("Risk basics", ["Risk basics (copy)"])).toBe("Risk basics (copy 2)");
    expect(copyTitle("Risk basics (copy)", ["Risk basics (copy)"])).toBe("Risk basics (copy 2)");
    expect(copyTitle("Risk basics (copy 2)", ["Risk basics (copy)", "Risk basics (copy 2)"])).toBe(
      "Risk basics (copy 3)",
    );
    expect(copyTitle("x".repeat(200)).length).toBe(200);
    // Lesson titles can be longer, and keep their "(copy)".
    expect(copyTitle("x".repeat(300), [], LESSON_TITLE_MAX_LENGTH)).toBe(
      `${"x".repeat(300)} (copy)`,
    );
  });

  it("tells a template from a course by its flag only", () => {
    expect(isCourseTemplate({ template: true })).toBe(true);
    expect(isCourseTemplate({ template: "true" })).toBe(false);
    expect(isCourseTemplate({})).toBe(false);
    expect(isCourseTemplate(null)).toBe(false);
    expect(isCourseTemplate([])).toBe(false);
  });

  it("offers layouts whose lessons are all real lesson types", () => {
    expect(COURSE_LAYOUTS.map((layout) => layout.key)).toEqual([...COURSE_LAYOUT_KEYS]);
    for (const layout of COURSE_LAYOUTS) {
      expect(findCourseLayout(layout.key)).toBe(layout);
      expect(countLayoutLessons(layout)).toBeGreaterThan(0);
      for (const section of layout.sections) {
        const slugs = section.lessons.map((lesson) => lesson.title.toLowerCase());
        expect(new Set(slugs).size).toBe(slugs.length);
        for (const lesson of section.lessons) {
          expect(studioLessonTypeCreateSchema.safeParse(lesson.type).success).toBe(true);
        }
      }
    }
    expect(findCourseLayout("nope")).toBeNull();
    expect(createCourseBodySchema.safeParse({ title: "A", layout: "mini_course" }).success).toBe(
      true,
    );
    expect(createCourseBodySchema.safeParse({ title: "A", layout: "nope" }).success).toBe(false);
  });
});
