import type { z } from "zod";
import type { studioCourseDetailSchema } from "@atlas/contracts/courses/course-authoring-schemas";

type CourseDetail = z.infer<typeof studioCourseDetailSchema>;

const FEATURES_TAG_KEY = "studioFeatures";
const COMMENTS_TAG_KEY = "comments";

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/** Comments are on until someone turns them off, as the lesson page treats them. */
export function courseCommentsEnabled(course: Pick<CourseDetail, "tags">): boolean {
  return record(record(course.tags?.[FEATURES_TAG_KEY])[COMMENTS_TAG_KEY])["enabled"] !== false;
}

export function mergeCourseCommentsIntoTags(
  tags: Record<string, unknown> | undefined,
  enabled: boolean,
): Record<string, unknown> {
  return {
    ...(tags ?? {}),
    [FEATURES_TAG_KEY]: {
      ...record(tags?.[FEATURES_TAG_KEY]),
      [COMMENTS_TAG_KEY]: { enabled },
    },
  };
}
