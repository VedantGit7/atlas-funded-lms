import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { createElement } from "../../../frontend/apps/web/node_modules/react";
import { renderToString } from "../../../frontend/apps/web/node_modules/react-dom/server";
import {
  LearnerDashboard,
  type LearnerDashboardData,
} from "../../../frontend/apps/web/src/features/learner/components/dashboard/LearnerDashboard";

it("keeps the learner home on the server, with no trading scene or live prices", () => {
  const dashboard = readFileSync(
    "frontend/apps/web/src/features/learner/components/dashboard/LearnerDashboard.tsx",
    "utf8",
  );
  expect(dashboard).not.toMatch(/^["']use client["'];/);
  expect(dashboard).not.toContain("useCurrency");
  const ui = readFileSync(
    "frontend/apps/web/src/features/learner/components/dashboard/dashboard-ui.tsx",
    "utf8",
  );
  // QA review 1 M36: the random BTC/USDT chart is gone.
  expect(ui).not.toContain("TradingScene");
});

it("server-renders the course to continue, by its title, with its next lesson", () => {
  const data: LearnerDashboardData = {
    displayName: "Ada",
    courses: [
      {
        courseId: "018f0000-0000-7000-8000-0000000000c1",
        title: "Risk Foundations",
        coverKey: null,
        category: null,
        enrolledAt: "2026-11-20T10:00:00.000Z",
        completedAt: null,
        lastActivityAt: "2026-11-26T10:00:00.000Z",
        totalLessons: 4,
        completedLessons: 1,
        progressPct: 25,
        status: "in_progress",
        nextLesson: { id: "018f0000-0000-7000-8000-0000000000a2", title: "Position sizing" },
        lessons: [
          { id: "018f0000-0000-7000-8000-0000000000a1", status: "completed" },
          { id: "018f0000-0000-7000-8000-0000000000a2", status: "in_progress" },
          { id: "018f0000-0000-7000-8000-0000000000a3", status: "not_started" },
          { id: "018f0000-0000-7000-8000-0000000000a4", status: "not_started" },
        ],
      },
    ],
    announcement: null,
    gamification: null,
    readiness: null,
    mastery: [],
    certificates: [],
    paths: [],
    readinessNote: null,
    retakeWaits: [],
    rewardCoupons: [],
    scorecards: [],
    exploreCourses: [],
  };
  const html = renderToString(createElement(LearnerDashboard, { data }));
  expect(html).toContain("Welcome back, Ada");
  expect(html).toContain("Risk Foundations");
  expect(html).toContain("Position sizing");
  expect(html).toContain("1 of 4 lessons done");
  expect(html).toContain(
    'href="/courses/018f0000-0000-7000-8000-0000000000c1/lessons/018f0000-0000-7000-8000-0000000000a2"',
  );
  // Gamification off: no streak, level or XP.
  expect(html).not.toContain("XP");
  expect(html).not.toContain("streak");
});

function myCourse(id: string, title: string, status: "in_progress" | "not_started" | "completed") {
  return {
    courseId: id,
    title,
    coverKey: null,
    category: null,
    enrolledAt: "2026-11-20T10:00:00.000Z",
    completedAt: null,
    lastActivityAt: null,
    totalLessons: 2,
    completedLessons: status === "completed" ? 2 : 0,
    progressPct: status === "completed" ? 100 : 0,
    status,
    nextLesson: null,
    lessons: [],
  };
}

const exploreCourse = {
  id: "018f0000-0000-7000-8000-0000000000e1",
  slug: "options-basics",
  title: "Options basics",
  description: null,
  accessTier: "PAID" as const,
  priceCents: 59900,
  currency: "INR",
  locked: false,
  level: "beginner" as const,
  category: null,
  featured: true,
  trending: false,
  compareAtPriceCents: null,
  durationSeconds: null,
  lessonCount: 8,
  studentCount: 0,
  instructor: null,
  progressPct: null,
  ratingAverage: null,
  ratingCount: 0,
  enrollmentStatus: "not_enrolled" as const,
  coverKey: null,
};

const emptyHome: Omit<LearnerDashboardData, "courses" | "exploreCourses"> = {
  displayName: null,
  announcement: null,
  gamification: null,
  readiness: null,
  mastery: [],
  certificates: [],
  paths: [],
  readinessNote: null,
  retakeWaits: [],
  rewardCoupons: [],
  scorecards: [],
};

it("lists courses to explore with a link to each course page, and the first 3 of the learner's own", () => {
  const data: LearnerDashboardData = {
    ...emptyHome,
    courses: [
      myCourse("018f0000-0000-7000-8000-0000000000c1", "Now learning", "in_progress"),
      myCourse("018f0000-0000-7000-8000-0000000000c2", "Done one", "completed"),
      myCourse("018f0000-0000-7000-8000-0000000000c3", "Done two", "completed"),
      myCourse("018f0000-0000-7000-8000-0000000000c4", "Done three", "completed"),
      myCourse("018f0000-0000-7000-8000-0000000000c5", "Done four", "completed"),
    ],
    exploreCourses: [exploreCourse],
  };
  const html = renderToString(createElement(LearnerDashboard, { data }));

  expect(html).toContain("Explore more courses");
  expect(html).toContain("Options basics");
  expect(html).toContain('href="/courses/018f0000-0000-7000-8000-0000000000e1"');
  expect(html).toContain("View course");
  expect(html).toContain("See all courses");
  expect(html).toContain('href="/courses"');
  // Sections start open; their headings are the toggles.
  expect(html).toContain('aria-expanded="true"');
  // Your courses: 4 besides the one to continue, 3 shown, the rest behind "Show all".
  expect(html).toContain("Done three");
  expect(html).not.toContain("Done four");
  expect(html).toContain("Show all 4 courses");
  // Own courses come before suggestions while the learner has one going.
  expect(html.indexOf("Your courses")).toBeLessThan(html.indexOf("Explore more courses"));
});

it("leads with courses to explore when there's nothing to continue, and hides it when there's nothing to join", () => {
  const fresh = renderToString(
    createElement(LearnerDashboard, {
      data: { ...emptyHome, courses: [], exploreCourses: [exploreCourse] },
    }),
  );
  expect(fresh).toContain("You&#x27;re not enrolled in a course yet");
  expect(fresh).toContain("Explore more courses");

  const none = renderToString(
    createElement(LearnerDashboard, { data: { ...emptyHome, courses: [], exploreCourses: [] } }),
  );
  expect(none).not.toContain("Explore more courses");
});
