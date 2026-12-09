import { createTenantRoute } from "@atlas/api";
import {
  coursePublishSettingsResponseSchema,
  getCoursePublishSettings,
  updateCoursePublishSettings,
  updateCoursePublishSettingsBodySchema,
  type CoursePublishSettingsResponse,
  type UpdateCoursePublishSettingsBody,
} from "../../../../../server/courses/course-publish-settings";
import { getRouteMetadata, putRouteMetadata } from "./route.metadata";

// Review before publishing (QA S2.2, owner decision D11: off by default).
export const GET = createTenantRoute<Record<string, never>, CoursePublishSettingsResponse>({
  metadata: getRouteMetadata,
  output: coursePublishSettingsResponseSchema,
  handler: async ({ tx }) => getCoursePublishSettings(tx),
});

export const PUT = createTenantRoute<
  UpdateCoursePublishSettingsBody,
  CoursePublishSettingsResponse
>({
  metadata: putRouteMetadata,
  body: updateCoursePublishSettingsBodySchema,
  output: coursePublishSettingsResponseSchema,
  handler: async ({ tx, ctx, input }) => updateCoursePublishSettings(tx, ctx, input),
});
