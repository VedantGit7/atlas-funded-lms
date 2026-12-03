import type { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import { uuidParamSchema } from "@atlas/membership/schemas/shared";
import { duplicateLesson } from "../../../../../../server/courses/course-copy.service";
import {
  duplicateLessonBodySchema,
  duplicateLessonResponseSchema,
  type DuplicateLessonBody,
} from "../../../../../../server/courses/course-copy.schemas";
import { postRouteMetadata } from "./route.metadata";

export const POST = createTenantRoute<
  DuplicateLessonBody,
  z.output<typeof duplicateLessonResponseSchema>,
  typeof uuidParamSchema
>({
  metadata: postRouteMetadata,
  params: uuidParamSchema,
  body: duplicateLessonBodySchema,
  output: duplicateLessonResponseSchema,
  handler: async ({ tx, ctx, params, input }) => {
    const lessonId = params["id"];
    if (!lessonId) throw new Error("Missing lesson id");
    return await duplicateLesson(tx, ctx, lessonId, input);
  },
});
