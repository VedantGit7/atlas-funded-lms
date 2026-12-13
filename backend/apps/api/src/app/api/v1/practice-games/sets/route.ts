import type { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import { practiceGamesService } from "@atlas/api-server/practice-games/practice-games.service";
import {
  CreatePracticeSetBodySchema,
  practiceSetResponseSchema,
} from "@atlas/api-server/practice-games/practice-games.schemas";
import { postPracticeSetRouteMetadata } from "../route.metadata";

type CreatePracticeSetBody = z.output<typeof CreatePracticeSetBodySchema>;

export const POST = createTenantRoute<
  CreatePracticeSetBody,
  z.output<typeof practiceSetResponseSchema>
>({
  metadata: postPracticeSetRouteMetadata,
  body: CreatePracticeSetBodySchema,
  output: practiceSetResponseSchema,
  handler: async ({ tx, ctx, input }) => practiceGamesService.createPracticeSet(tx, ctx, input),
});
