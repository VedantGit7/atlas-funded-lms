import type { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import { uuidParamSchema } from "@atlas/membership/schemas/shared";
import { practiceGamesService } from "@atlas/api-server/practice-games/practice-games.service";
import {
  AddPracticeSetQuestionsBodySchema,
  practiceSetAddQuestionsResponseSchema,
  practiceSetQuestionsResponseSchema,
} from "@atlas/api-server/practice-games/practice-games.schemas";
import {
  getPracticeSetQuestionsRouteMetadata,
  postPracticeSetQuestionsRouteMetadata,
} from "./route.metadata";

type AddPracticeSetQuestionsBody = z.output<typeof AddPracticeSetQuestionsBodySchema>;

export const GET = createTenantRoute<
  Record<string, never>,
  z.output<typeof practiceSetQuestionsResponseSchema>,
  typeof uuidParamSchema
>({
  metadata: getPracticeSetQuestionsRouteMetadata,
  params: uuidParamSchema,
  output: practiceSetQuestionsResponseSchema,
  handler: async ({ tx, params }) => {
    const setId = params["id"];
    if (!setId) throw new Error("Missing practice set id");
    return practiceGamesService.listPracticeSetQuestions(tx, setId);
  },
});

export const POST = createTenantRoute<
  AddPracticeSetQuestionsBody,
  z.output<typeof practiceSetAddQuestionsResponseSchema>,
  typeof uuidParamSchema
>({
  metadata: postPracticeSetQuestionsRouteMetadata,
  params: uuidParamSchema,
  body: AddPracticeSetQuestionsBodySchema,
  output: practiceSetAddQuestionsResponseSchema,
  handler: async ({ tx, ctx, params, input }) => {
    const setId = params["id"];
    if (!setId) throw new Error("Missing practice set id");
    return practiceGamesService.addPracticeSetQuestions(tx, ctx, setId, input);
  },
});
