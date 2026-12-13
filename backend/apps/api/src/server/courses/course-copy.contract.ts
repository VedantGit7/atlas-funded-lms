/**
 * Copying courses, sections and lessons, and starting a course from a template
 * or a ready-made layout (QA review 1 section 6.1, "Month 1": duplicate course
 * or lesson and templates; S3.9).
 *
 * Shared by the API and Studio, so no zod here: the request schemas are in
 * `course-copy.schemas.ts`.
 */

/** A course kept as a template: never published, used to start new courses. */
export const COURSE_TEMPLATE_METADATA_KEY = "template";

export function isCourseTemplate(metadata: unknown): boolean {
  return (
    !!metadata &&
    typeof metadata === "object" &&
    !Array.isArray(metadata) &&
    (metadata as Record<string, unknown>)[COURSE_TEMPLATE_METADATA_KEY] === true
  );
}

/** Lessons a layout adds are marked so submitting can catch the empty ones. */
export const LAYOUT_LESSON_CONTENT_KEY = "fromLayout";

/** What a course copy takes with it, and what it leaves, shown before copying. */
export const COURSE_COPY_INCLUDES = [
  "Title, descriptions, image, category and instructors",
  "Price and course settings, FAQs and what learners will learn",
  "Every section and lesson: articles, videos, files, quizzes, live classes and attachments",
] as const;

export const COURSE_COPY_LEAVES = [
  "Learners, their progress, reviews and comments",
  "Certificates, coupons and sales",
] as const;

export type CourseLayoutLessonType =
  | "article"
  | "video"
  | "section_quiz"
  | "live"
  | "pdf"
  | "assignment";

export type CourseLayoutSection = {
  title: string;
  lessons: ReadonlyArray<{ title: string; type: CourseLayoutLessonType }>;
};

export type CourseLayout = {
  key: string;
  title: string;
  /** One sentence: who it suits. */
  description: string;
  sections: ReadonlyArray<CourseLayoutSection>;
};

function weeklyClass(week: number): CourseLayoutSection {
  return {
    title: `Week ${String(week)}`,
    lessons: [
      { title: `Week ${String(week)} live class`, type: "live" },
      { title: `Week ${String(week)} workbook`, type: "pdf" },
      { title: `Week ${String(week)} assignment`, type: "assignment" },
    ],
  };
}

function numberedModule(number: number): CourseLayoutSection {
  return {
    title: `Module ${String(number)}`,
    lessons: [
      { title: `Lesson ${String(number)}.1`, type: "video" },
      { title: `Lesson ${String(number)}.2`, type: "article" },
      { title: `Module ${String(number)} quiz`, type: "section_quiz" },
    ],
  };
}

/**
 * Ready-made course outlines. Each adds its sections and empty draft lessons
 * of the right type; the course can't be submitted until each lesson is filled
 * in or deleted.
 */
export const COURSE_LAYOUTS: ReadonlyArray<CourseLayout> = [
  {
    key: "mini_course",
    title: "Mini course",
    description: "One topic in a few short lessons, with a quiz at the end.",
    sections: [
      { title: "Start here", lessons: [{ title: "Welcome", type: "article" }] },
      {
        title: "Lessons",
        lessons: [
          { title: "Lesson 1", type: "video" },
          { title: "Lesson 2", type: "video" },
          { title: "Lesson 3", type: "video" },
        ],
      },
      {
        title: "Wrap up",
        lessons: [
          { title: "Check your understanding", type: "section_quiz" },
          { title: "What's next", type: "article" },
        ],
      },
    ],
  },
  {
    key: "full_course",
    title: "Full course",
    description: "Modules of lessons, each with a quiz, and a final assessment.",
    sections: [
      {
        title: "Introduction",
        lessons: [
          { title: "Welcome", type: "article" },
          { title: "How this course works", type: "video" },
        ],
      },
      numberedModule(1),
      numberedModule(2),
      numberedModule(3),
      {
        title: "Final assessment",
        lessons: [
          { title: "Final assessment", type: "section_quiz" },
          { title: "Next steps", type: "article" },
        ],
      },
    ],
  },
  {
    key: "live_cohort",
    title: "Live cohort",
    description: "Weekly live classes with a workbook and an assignment each week.",
    sections: [
      {
        title: "Orientation",
        lessons: [
          { title: "Welcome to the cohort", type: "article" },
          { title: "Kick-off call", type: "live" },
        ],
      },
      weeklyClass(1),
      weeklyClass(2),
      weeklyClass(3),
      weeklyClass(4),
      {
        title: "Graduation",
        lessons: [
          { title: "Closing session", type: "live" },
          { title: "What's next", type: "article" },
        ],
      },
    ],
  },
];

export const COURSE_LAYOUT_KEYS = ["mini_course", "full_course", "live_cohort"] as const;
export type CourseLayoutKey = (typeof COURSE_LAYOUT_KEYS)[number];

export function findCourseLayout(key: string): CourseLayout | null {
  return COURSE_LAYOUTS.find((layout) => layout.key === key) ?? null;
}

export function countLayoutLessons(layout: CourseLayout): number {
  return layout.sections.reduce((total, section) => total + section.lessons.length, 0);
}

/** "Lesson 1 (copy)", then "Lesson 1 (copy 2)" when that name is taken. */
export function copyTitle(
  title: string,
  taken: ReadonlyArray<string> = [],
  maxLength = 200,
): string {
  const base = title.replace(/ \(copy(?: \d+)?\)$/, "");
  const used = new Set(taken);
  const first = `${base} (copy)`;
  if (!used.has(first)) return first.slice(0, maxLength);
  let n = 2;
  while (used.has(`${base} (copy ${String(n)})`)) n += 1;
  return `${base} (copy ${String(n)})`.slice(0, maxLength);
}
