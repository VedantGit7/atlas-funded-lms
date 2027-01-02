import type { TenantTx } from "@atlas/db";
import { listPublishedCoursesPaginated } from "./courses.repository";
import { getLearnerCourseDetail } from "./courses.service";
import { getLearnerCourseOutline } from "./course-outline.service";
import { courseListQuerySchema } from "./schemas";
import type {
  PublicCourseDetailResponse,
  PublicCourseListQuery,
  PublicCourseListResponse,
} from "./public-courses.schemas";

/**
 * Stands in for "no learner" in the shared catalogue queries: no membership
 * has this id, so nothing joins to an enrolment or to progress.
 */
const NO_MEMBERSHIP = "00000000-0000-0000-0000-000000000000";

/** Published courses for visitors who aren't signed in (QA review 1 M3, D7). */
export async function listPublicCourses(
  tx: TenantTx,
  query: PublicCourseListQuery,
): Promise<PublicCourseListResponse> {
  const result = await listPublishedCoursesPaginated({
    tx,
    membershipId: NO_MEMBERSHIP,
    query: courseListQuerySchema.parse({
      limit: query.limit,
      sort: query.sort,
      ...(query.cursor ? { cursor: query.cursor } : {}),
      ...(query.q ? { q: query.q } : {}),
    }),
  });

  return {
    data: {
      items: result.items.map((item) => ({
        id: item.id,
        slug: item.slug,
        title: item.title,
        description: item.description,
        coverKey: item.coverKey,
        accessTier: item.accessTier,
        priceCents: item.priceCents,
        currency: item.currency,
        compareAtPriceCents: item.compareAtPriceCents,
        level: item.level,
        category: item.category,
        durationSeconds: item.durationSeconds,
        lessonCount: item.lessonCount,
        studentCount: item.studentCount,
        instructor: item.instructor,
        ratingAverage: item.ratingAverage,
        ratingCount: item.ratingCount,
      })),
      pageInfo: result.pageInfo,
    },
  };
}

/** One published course and its outline (titles, types and lengths only). */
export async function getPublicCourse(
  tx: TenantTx,
  tenantId: string,
  courseId: string,
): Promise<PublicCourseDetailResponse> {
  const ctx = { tenantId, actorMembershipId: NO_MEMBERSHIP };
  // The outline first: it answers "not found" for anything not published,
  // where the course page would say a course in review is "being updated".
  const { data: outline } = await getLearnerCourseOutline(tx, ctx, courseId);
  const { data: course } = await getLearnerCourseDetail(tx, ctx, courseId);

  return {
    data: {
      id: course.id,
      slug: course.slug,
      title: course.title,
      description: course.description,
      shortDescription: course.shortDescription,
      coverKey: course.coverKey,
      accessTier: course.accessTier,
      priceCents: course.priceCents,
      currency: course.currency,
      compareAtPriceCents: course.compareAtPriceCents,
      level: course.level,
      category: course.category,
      instructors: course.instructors,
      outcomes: course.outcomes,
      faqs: course.faqs,
      promoVideoUrl: course.promoVideoUrl,
      studentCount: course.studentCount,
      totalLessons: outline.totalLessons,
      modules: outline.modules.map((module) => ({
        id: module.id,
        title: module.title,
        position: module.position,
        contentKind: module.contentKind,
        lessons: module.lessons.map((lesson) => ({
          id: lesson.id,
          title: lesson.title,
          position: lesson.position,
          durationSeconds: lesson.durationSeconds,
          lessonType: lesson.lessonType,
          isPreview: lesson.isPreview,
        })),
      })),
      updatedAt: course.updatedAt,
    },
  };
}
