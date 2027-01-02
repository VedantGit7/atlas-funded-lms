import type { TenantTx } from "@atlas/db";
import { getPublicCourse } from "../courses/public-courses.service";
import { lessonNotFound } from "./lessons.errors";
import {
  findLessonWithModuleAndCourse,
  isLessonLearnerVisible,
  mapContentFields,
} from "./lessons.repository";
import { buildPublicPreviewContent } from "./lessons.service";
import type { PublicPreviewLessonResponse } from "./public-lesson.schemas";

const VIDEO_PROVIDERS = new Set(["youtube", "vimeo", "bunny"]);

/**
 * A free preview lesson for a visitor. The course must be one the public
 * catalogue shows, and the lesson published, listed in its outline and
 * marked "Free preview"; anything else is "not found", never "locked", so
 * the answer says nothing about lessons a visitor can't read.
 */
export async function getPublicPreviewLesson(
  tx: TenantTx,
  ctx: { tenantId: string; requestId: string },
  courseId: string,
  lessonId: string,
): Promise<PublicPreviewLessonResponse> {
  // Answers "not found" for a course that isn't published.
  const { data: course } = await getPublicCourse(tx, ctx.tenantId, courseId);
  const outlineLessons = course.modules.flatMap((module) => module.lessons);
  const listed = outlineLessons.find((lesson) => lesson.id === lessonId);
  if (!listed?.isPreview) throw lessonNotFound();

  const lesson = await findLessonWithModuleAndCourse({ tx, lessonId });
  if (
    !lesson ||
    lesson.tenantId !== ctx.tenantId ||
    lesson.courseId !== courseId ||
    !isLessonLearnerVisible(lesson)
  ) {
    throw lessonNotFound();
  }

  const fields = mapContentFields(lesson.contentJson);
  if (!fields.isPreview) throw lessonNotFound();

  const previews = outlineLessons.filter((entry) => entry.isPreview);
  const index = previews.findIndex((entry) => entry.id === lessonId);
  const content = await buildPublicPreviewContent(tx, ctx, lesson);

  return {
    data: {
      id: lesson.id,
      courseId,
      courseTitle: course.title,
      title: lesson.title,
      description: fields.description,
      lessonType: listed.lessonType,
      content,
      // A video lesson's own player link; other kinds show no video.
      videoProvider:
        content?.kind === "video" &&
        lesson.videoProvider &&
        VIDEO_PROVIDERS.has(lesson.videoProvider)
          ? (lesson.videoProvider as "youtube" | "vimeo" | "bunny")
          : null,
      videoUrl: content?.kind === "video" ? lesson.videoUrl : null,
      durationSeconds: lesson.durationSeconds,
      previousPreviewLessonId: index > 0 ? (previews[index - 1]?.id ?? null) : null,
      nextPreviewLessonId: previews[index + 1]?.id ?? null,
      totalLessons: course.totalLessons,
    },
  };
}
