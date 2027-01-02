import { formatMoneyMinor } from "../../../../lib/format/academy-settings";
import { originalPriceCents } from "../../../courses/course-pricing";
import { formatLessonDuration } from "../../../lessons/course-outline-model";

/**
 * Links and labels for the public course catalogue (QA review 1 M3, M4). The
 * plan a visitor picked on the pricing section rides along on every link, so
 * it is still there when they create their account.
 */

export type PublicPlan = "foundation" | "pro";

const PLAN_NAMES: Record<PublicPlan, string> = { foundation: "Foundation", pro: "Pro" };

export function readPublicPlan(value: string | string[] | undefined): PublicPlan | null {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw === "foundation" || raw === "pro" ? raw : null;
}

export function publicPlanName(plan: PublicPlan): string {
  return PLAN_NAMES[plan];
}

function withQuery(path: string, params: Record<string, string | null | undefined>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) query.set(key, value);
  }
  return query.size > 0 ? `${path}?${query.toString()}` : path;
}

export function publicCatalogHref(
  plan: PublicPlan | null,
  extra: { q?: string | null; sort?: string | null; cursor?: string | null } = {},
): string {
  return withQuery("/courses", { q: extra.q, sort: extra.sort, cursor: extra.cursor, plan });
}

export function publicCourseHref(courseId: string, plan: PublicPlan | null): string {
  return withQuery(`/courses/${courseId}`, { plan });
}

/** Create an account, then come back to this course to enrol. */
export function publicSignupHref(courseId: string, plan: PublicPlan | null): string {
  return withQuery("/signup", { plan, next: `/courses/${courseId}` });
}

export function publicSigninHref(courseId: string): string {
  return withQuery("/login", { next: `/courses/${courseId}` });
}

/** Sign-up from a free preview lesson comes back to the same lesson. */
export function publicLessonSignupHref(
  courseId: string,
  lessonId: string,
  plan: PublicPlan | null,
): string {
  return withQuery("/signup", { plan, next: `/courses/${courseId}/lessons/${lessonId}` });
}

export function publicLessonSigninHref(courseId: string, lessonId: string): string {
  return withQuery("/login", { next: `/courses/${courseId}/lessons/${lessonId}` });
}

export type PublicPrice = { label: string; compareAt: string | null; free: boolean };

export function publicCoursePrice(course: {
  accessTier: "FREE" | "PAID";
  priceCents: number | null;
  currency: string | null;
  compareAtPriceCents: number | null;
}): PublicPrice {
  const original = originalPriceCents(course);
  const compareAt = original == null ? null : formatMoneyMinor(original, course.currency);
  if (course.accessTier === "FREE" || !course.priceCents) {
    return { label: "Free", compareAt, free: true };
  }
  return { label: formatMoneyMinor(course.priceCents, course.currency), compareAt, free: false };
}

const LEVEL_LABELS: Record<string, string> = {
  beginner: "Beginner",
  intermediate: "Intermediate",
  advanced: "Advanced",
};

/** "Beginner · 12 lessons · 1 h 40 min": only the parts the course has. */
export function publicCourseFacts(course: {
  level: string | null;
  lessonCount: number;
  durationSeconds: number | null;
}): string[] {
  const facts: string[] = [];
  if (course.level) facts.push(LEVEL_LABELS[course.level] ?? course.level);
  if (course.lessonCount > 0) {
    facts.push(`${String(course.lessonCount)} ${course.lessonCount === 1 ? "lesson" : "lessons"}`);
  }
  const length = formatLessonDuration(course.durationSeconds);
  if (length) facts.push(length);
  return facts;
}

/**
 * A course description, written in markdown, as one plain line for a card:
 * "**every lesson type**" reads "every lesson type".
 */
export function plainTextExcerpt(markdown: string | null): string | null {
  if (!markdown) return null;
  const text = markdown
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+[.)])\s+/gm, "")
    .replace(/[*_`~|]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > 0 ? text : null;
}
