"use client";

import { useQuery } from "@tanstack/react-query";
import { clientApi } from "../../../lib/client-api";

/**
 * Review before publishing (QA S2.2, owner decision D11: off by default).
 * Off: Publish puts a course live. On: Publish sends it to a reviewer.
 */
export type CoursePublishSettings = { reviewBeforePublishing: boolean };

export const COURSE_PUBLISH_SETTINGS_PATH = "/api/v1/courses/publish-settings";
export const coursePublishSettingsQueryKey = ["course-publish-settings"] as const;

/** Whether Publish sends courses for review; false until it's known, as in the default. */
export function useReviewBeforePublishing(): boolean {
  const query = useQuery({
    queryKey: coursePublishSettingsQueryKey,
    queryFn: async () =>
      (await clientApi.get<{ data: CoursePublishSettings }>(COURSE_PUBLISH_SETTINGS_PATH)).data,
    staleTime: 60_000,
  });
  return query.data?.reviewBeforePublishing ?? false;
}

/** The button that publishes a draft course: says what it will do. */
export function publishButtonLabel(reviewBeforePublishing: boolean, pending: boolean): string {
  if (reviewBeforePublishing) return pending ? "Submitting…" : "Submit for review";
  return pending ? "Publishing…" : "Publish";
}

/** What happened after Publish, from the status the course ended up in. */
export function publishedMessage(status: string): string {
  return status === "PUBLISHED"
    ? "Course published. Learners can see it now."
    : "Course sent for review. It goes live once a reviewer approves it.";
}
