import type { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import { uuidParamSchema } from "@atlas/membership/schemas/shared";
import { studioLessonDetailResponseSchema } from "../../../../../../server/lessons/lesson-schemas";
import { saveLessonLiveClass } from "../../../../../../server/lessons/lesson-live-class.service";
import type { LiveClassInput } from "../../../../../../server/lessons/live-class.contract";
import { liveClassInputSchema } from "../../../../../../server/lessons/live-class.schemas";
import { putRouteMetadata } from "./route.metadata";

export const PUT = createTenantRoute<
  LiveClassInput,
  z.output<typeof studioLessonDetailResponseSchema>,
  typeof uuidParamSchema
>({
  metadata: putRouteMetadata,
  params: uuidParamSchema,
  body: liveClassInputSchema,
  output: studioLessonDetailResponseSchema,
  handler: async ({ tx, ctx, params, input }) => {
    const lessonId = params["id"];
    if (!lessonId) throw new Error("Missing lesson id");
    return await saveLessonLiveClass(tx, ctx, lessonId, input);
  },
});
