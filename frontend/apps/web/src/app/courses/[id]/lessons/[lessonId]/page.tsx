import type { Metadata } from "next";
import type { z } from "zod";
import { PageGate } from "../../../../../components/patterns/PageGate";
import {
  COURSE_BEING_UPDATED,
  CourseBeingUpdated,
} from "../../../../../features/courses/course-being-updated";
import { LessonPlayerShell } from "../../../../../features/lessons/lesson-player-shell";
import { LessonPreviewForMember } from "../../../../../features/lessons/lesson-preview-for-member";
import { PublicPreviewLesson } from "../../../../../features/public/components/catalog/PublicPreviewLesson";
import {
  loadAcademyRef,
  loadPublicCourse,
  loadPublicPreviewLesson,
  loadWhatsappHref,
} from "../../../../../features/public/components/catalog/public-catalog.server";
import { readPublicPlan } from "../../../../../features/public/components/catalog/public-catalog-model";
import { JsonLdScript } from "../../../../../features/public/seo/JsonLdScript";
import { buildLessonJsonLd } from "../../../../../features/public/seo/structured-data";
import { ServerApiError, serverApi } from "../../../../../lib/server-api";
import { redirectUnauthenticatedToLogin } from "../../../../../lib/server/shell-auth-redirect";
import { hasSignedInViewer } from "../../../../../lib/server/viewer-session";
import type { courseDetailResponseSchema } from "@atlas/contracts/courses/schemas";
import type { learnerLessonDetailResponseSchema } from "@atlas/contracts/lessons/lesson-schemas";
import type { learnerCourseOutlineResponseSchema } from "@atlas/contracts/courses/course-outline.schemas";
import { courseOutlinePath } from "../../../../../features/lessons/course-outline-model";

type CourseDetailResponse = z.infer<typeof courseDetailResponseSchema>;
type LearnerLessonDetailResponse = z.infer<typeof learnerLessonDetailResponseSchema>;
type LearnerCourseOutlineResponse = z.infer<typeof learnerCourseOutlineResponseSchema>;

type LessonPlayerPageProps = {
  params: Promise<{ id: string; lessonId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** A free preview lesson, when this is one; null otherwise or if it can't be read. */
function loadPreview(courseId: string, lessonId: string) {
  return loadPublicPreviewLesson(courseId, lessonId).catch(() => null);
}

export async function generateMetadata({ params }: LessonPlayerPageProps): Promise<Metadata> {
  if (await hasSignedInViewer()) {
    return {};
  }
  const { id, lessonId } = await params;
  const lesson = await loadPreview(id, lessonId);
  if (!lesson) {
    return {};
  }
  const description = lesson.description?.trim().slice(0, 160);
  return {
    title: `${lesson.title} | ${lesson.courseTitle}`,
    ...(description ? { description } : {}),
  };
}

/** What a visitor sees: a free preview lesson, or the sign-in page for any other. */
async function VisitorLessonPage({
  courseId,
  lessonId,
  plan,
}: {
  courseId: string;
  lessonId: string;
  plan: string | string[] | undefined;
}) {
  const lesson = await loadPreview(courseId, lessonId);
  if (!lesson) {
    return redirectUnauthenticatedToLogin(`/courses/${courseId}/lessons/${lessonId}`);
  }
  const [course, academy, whatsappHref] = await Promise.all([
    loadPublicCourse(courseId).catch(() => null),
    loadAcademyRef(),
    loadWhatsappHref(lesson.courseTitle),
  ]);
  return (
    <>
      <JsonLdScript
        data={buildLessonJsonLd(
          {
            courseId,
            courseTitle: lesson.courseTitle,
            lessonId,
            title: lesson.title,
            description: lesson.description,
            updatedAt: null,
          },
          academy,
        )}
      />
      <PublicPreviewLesson
        lesson={lesson}
        course={course}
        plan={readPublicPlan(plan)}
        shareUrl={`${academy.origin}/courses/${courseId}/lessons/${lessonId}`}
        whatsappHref={whatsappHref}
      />
    </>
  );
}

export default async function LessonPlayerPage({ params, searchParams }: LessonPlayerPageProps) {
  const { id: courseId, lessonId } = await params;

  if (!(await hasSignedInViewer())) {
    return (
      <VisitorLessonPage
        courseId={courseId}
        lessonId={lessonId}
        plan={(await searchParams)["plan"]}
      />
    );
  }

  try {
    const [course, lesson, outline] = await Promise.all([
      serverApi.get<CourseDetailResponse>(`/api/v1/courses/${courseId}`),
      serverApi.get<LearnerLessonDetailResponse>(`/api/v1/lessons/${lessonId}`),
      // The outline beside the lesson is a convenience: without it the lesson
      // still opens, with Previous and Next.
      serverApi
        .get<LearnerCourseOutlineResponse>(courseOutlinePath(courseId))
        .then((response) => response.data)
        .catch(() => null),
    ]);

    if (course.data.enrollmentStatus !== "enrolled") {
      const preview = await loadPreview(courseId, lessonId);
      if (preview) {
        return <LessonPreviewForMember lesson={preview} />;
      }
      return (
        <PageGate
          state="denied"
          title="Lesson player"
          deniedMessage="Enroll in this course to access lessons."
        />
      );
    }

    return (
      <PageGate state="ready" title={lesson.data.title}>
        <LessonPlayerShell
          key={lesson.data.id}
          courseTitle={course.data.title}
          lesson={lesson.data}
          outline={outline}
        />
      </PageGate>
    );
  } catch (error) {
    if (error instanceof ServerApiError) {
      if (error.code === COURSE_BEING_UPDATED) {
        return <CourseBeingUpdated />;
      }

      if (error.status === 404 || error.status === 403) {
        // Not enrolled: a free preview lesson still opens.
        const preview = await loadPreview(courseId, lessonId);
        if (preview) {
          return <LessonPreviewForMember lesson={preview} />;
        }
        return (
          <PageGate
            state="not_found"
            title="Lesson player"
            notFoundMessage="Lesson not found or access denied."
          />
        );
      }

      if (error.status === 401) {
        return (
          <PageGate
            state="denied"
            title="Lesson player"
            deniedMessage="Sign in with an active membership to view this lesson."
          />
        );
      }
    }

    throw error;
  }
}
