import { createTenantRoute } from "@atlas/api";
import { duplicateCourse } from "../../../../../../server/courses/course-copy.service";
import {
  duplicateCourseBodySchema,
  duplicateCourseResponseSchema,
  type DuplicateCourseBody,
  type DuplicateCourseResponse,
} from "../../../../../../server/courses/course-copy.schemas";
import { courseIdParamsSchema } from "../../../../../../server/courses/schemas";
import { postRouteMetadata } from "./route.metadata";

export const POST = createTenantRoute<
  DuplicateCourseBody,
  DuplicateCourseResponse,
  typeof courseIdParamsSchema
>({
  metadata: postRouteMetadata,
  params: courseIdParamsSchema,
  body: duplicateCourseBodySchema,
  output: duplicateCourseResponseSchema,
  handler: async ({ tx, ctx, params, input }) => {
    const courseId = params["id"];
    if (!courseId) throw new Error("Missing course id");
    return await duplicateCourse(tx, ctx, courseId, input);
  },
});
