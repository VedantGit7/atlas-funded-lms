import type { Metadata } from "next";
import type { z } from "zod";
import { PageGate } from "../../../components/patterns/PageGate";
import {
  COURSE_BEING_UPDATED,
  CourseBeingUpdated,
} from "../../../features/courses/course-being-updated";
import { CourseDetail } from "../../../features/courses/course-detail";
import { CourseCouponChecker } from "../../../features/courses/CourseCouponChecker";
import { CourseBatchesCard } from "../../../features/courses/CourseBatchesCard";
import type { CourseBatchesResponse } from "@atlas/contracts/batch-seats/batch-seats.schemas";
import { CourseStorePricing } from "../../../features/courses/CourseStorePricing";
import { ServerApiError, serverApi } from "../../../lib/server-api";
import { hasSignedInViewer } from "../../../lib/server/viewer-session";
import {
  loadPublicCourse,
  PublicCoursePage,
} from "../../../features/public/components/catalog/public-catalog.server";
import type {
  courseDetailResponseSchema,
  courseModulesResponseSchema,
} from "@atlas/contracts/courses/schemas";
import type { learnerCourseOutlineResponseSchema } from "@atlas/contracts/courses/course-outline.schemas";
import { courseOutlinePath } from "../../../features/lessons/course-outline-model";
import { practiceServerApi } from "@/modules/practice/practice.server-api";

type CourseDetailResponse = z.infer<typeof courseDetailResponseSchema>;
type CourseModulesResponse = z.infer<typeof courseModulesResponseSchema>;
type LearnerCourseOutlineResponse = z.infer<typeof learnerCourseOutlineResponseSchema>;

type CourseDetailPageProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** Visitors see the course's own name and summary in the tab and in link previews. */
export async function generateMetadata({ params }: CourseDetailPageProps): Promise<Metadata> {
  if (await hasSignedInViewer()) {
    return {};
  }
  const { id } = await params;
  const course = await loadPublicCourse(id).catch(() => null);
  if (!course) {
    return {};
  }
  const description = course.shortDescription?.trim() || course.description?.trim().slice(0, 160);
  return { title: course.title, ...(description ? { description } : {}) };
}

export default async function CourseDetailPage({ params, searchParams }: CourseDetailPageProps) {
  const { id } = await params;
  const query = await searchParams;
  // Visitors see the public course page (QA review 1 M3, D7).
  if (!(await hasSignedInViewer())) {
    return <PublicCoursePage courseId={id} params={query} />;
  }
  const tagId = typeof query["tagId"] === "string" ? query["tagId"] : undefined;

  try {
    const [course, modules] = await Promise.all([
      serverApi.get<CourseDetailResponse>(`/api/v1/courses/${id}`),
      serverApi.get<CourseModulesResponse>(`/api/v1/courses/${id}/modules`),
    ]);
    // Every chapter and lesson, with the learner's own progress once enrolled
    // (QA review 1 M38, review 2 H20); the page still shows the chapters if it
    // can't be loaded.
    const outline = await serverApi
      .get<LearnerCourseOutlineResponse>(courseOutlinePath(id))
      .then((response) => response.data)
      .catch(() => null);
    // Enrolled learners get a link to the practice sets made for this course;
    // the page loads without it if Practice can't be reached.
    const practiceSetCount =
      course.data.enrollmentStatus === "enrolled"
        ? await practiceServerApi
            .getDueQueue({ limit: 1 })
            .then(
              (response) =>
                response.data.availableDecks.filter((deck) => deck.courseId === id).length,
            )
            .catch(() => 0)
        : 0;
    // The course's batches and seats (competitor plan #18); the page loads
    // without them if they can't be read.
    const batches = await serverApi
      .get<CourseBatchesResponse>(`/api/v1/courses/${id}/batches`)
      .then((response) => response.data.items)
      .catch(() => []);

    return (
      <PageGate state="ready" title={course.data.title}>
        <CourseDetail
          course={course.data}
          modules={modules.data.items}
          outline={outline}
          practiceSetCount={practiceSetCount}
          {...(tagId ? { tagId } : {})}
        />
        {/* A coupon only matters for a paid course the learner hasn't bought (QA review 2). */}
        {course.data.accessTier === "PAID" && course.data.enrollmentStatus !== "enrolled" ? (
          <CourseCouponChecker courseId={id} />
        ) : null}
        {batches.length > 0 ? <CourseBatchesCard courseId={id} initialBatches={batches} /> : null}
        <CourseStorePricing courseId={id} />
      </PageGate>
    );
  } catch (error) {
    if (error instanceof ServerApiError) {
      if (error.code === COURSE_BEING_UPDATED) {
        return <CourseBeingUpdated />;
      }

      if (error.status === 404 || error.status === 403) {
        return (
          <PageGate
            state="not_found"
            title="Course detail"
            notFoundMessage="Course not found or access denied."
          />
        );
      }

      if (error.status === 401) {
        return (
          <PageGate
            state="denied"
            title="Course detail"
            deniedMessage="Sign in with an active membership to view this course."
          />
        );
      }

      if (error.code === "MEMBERSHIP_SUSPENDED") {
        return (
          <PageGate
            state="denied"
            title="Course detail"
            deniedMessage="Your membership is suspended and cannot access courses."
          />
        );
      }
    }

    throw error;
  }
}
