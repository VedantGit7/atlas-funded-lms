import type { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import { uuidParamSchema } from "@atlas/membership/schemas/shared";
import { practiceGamesService } from "@atlas/api-server/practice-games/practice-games.service";
import {
  UpdatePracticeSetBodySchema,
  practiceSetDeleteResponseSchema,
  practiceSetResponseSchema,
} from "@atlas/api-server/practice-games/practice-games.schemas";
import { deletePracticeSetRouteMetadata, patchPracticeSetRouteMetadata } from "./route.metadata";

type UpdatePracticeSetBody = z.output<typeof UpdatePracticeSetBodySchema>;

export const PATCH = createTenantRoute<
  UpdatePracticeSetBody,
  z.output<typeof practiceSetResponseSchema>,
  typeof uuidParamSchema
>({
  metadata: patchPracticeSetRouteMetadata,
  params: uuidParamSchema,
  body: UpdatePracticeSetBodySchema,
  output: practiceSetResponseSchema,
  handler: async ({ tx, ctx, params, input }) => {
    const setId = params["id"];
    if (!setId) throw new Error("Missing practice set id");
    return practiceGamesService.updatePracticeSet(tx, ctx, setId, input);
  },
});

export const DELETE = createTenantRoute<
  Record<string, never>,
  z.output<typeof practiceSetDeleteResponseSchema>,
  typeof uuidParamSchema
>({
  metadata: deletePracticeSetRouteMetadata,
  params: uuidParamSchema,
  output: practiceSetDeleteResponseSchema,
  handler: async ({ tx, ctx, params }) => {
    const setId = params["id"];
    if (!setId) throw new Error("Missing practice set id");
    return practiceGamesService.deletePracticeSet(tx, ctx, setId);
  },
});
