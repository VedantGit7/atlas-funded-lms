import { createTenantRoute } from "@atlas/api";
import { uuidParamSchema } from "@atlas/membership/schemas/shared";
import {
  lessonAssignmentResponseSchema,
  putLessonAssignmentBodySchema,
  type LessonAssignmentResponse,
  type PutLessonAssignmentBody,
} from "../../../../../../server/lessons/lesson-assignment.schemas";
import {
  getLessonAssignment,
  putLessonAssignment,
} from "../../../../../../server/lessons/lesson-assignment.service";
import { getRouteMetadata, putRouteMetadata } from "./route.metadata";

export const GET = createTenantRoute<
  Record<string, never>,
  LessonAssignmentResponse,
  typeof uuidParamSchema
>({
  metadata: getRouteMetadata,
  params: uuidParamSchema,
  output: lessonAssignmentResponseSchema,
  handler: async ({ tx, ctx, params }) => {
    const lessonId = params["id"];
    if (!lessonId) throw new Error("Missing lesson id");
    return await getLessonAssignment(tx, ctx, lessonId);
  },
});

export const PUT = createTenantRoute<
  PutLessonAssignmentBody,
  LessonAssignmentResponse,
  typeof uuidParamSchema
>({
  metadata: putRouteMetadata,
  params: uuidParamSchema,
  body: putLessonAssignmentBodySchema,
  output: lessonAssignmentResponseSchema,
  handler: async ({ tx, ctx, params, input }) => {
    const lessonId = params["id"];
    if (!lessonId) throw new Error("Missing lesson id");
    return await putLessonAssignment(tx, ctx, lessonId, input);
  },
});
