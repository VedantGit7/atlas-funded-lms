import type { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import { practiceGamesService } from "@atlas/api-server/practice-games/practice-games.service";
import { practiceGamesResponseSchema } from "@atlas/api-server/practice-games/practice-games.schemas";
import { getPracticeGamesRouteMetadata } from "./route.metadata";

export const GET = createTenantRoute<
  Record<string, never>,
  z.output<typeof practiceGamesResponseSchema>
>({
  metadata: getPracticeGamesRouteMetadata,
  output: practiceGamesResponseSchema,
  handler: async ({ tx }) => practiceGamesService.listPracticeGames(tx),
});
